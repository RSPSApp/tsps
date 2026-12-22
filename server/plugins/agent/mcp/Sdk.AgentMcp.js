// Code against the player SDK (docs/player-sdk.md). execute_code runs an async function body that
// sees `sdk` (four groups: read, write, queries, actions), `log`, `params` and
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
      const p = sdkEvent.sdk.client.read.getPlayer();
      world = { x: p.x, y: p.y, z: p.z, hitpoints: p.hitpoints, busy: p.busy, open: p.open, dialog: sdkEvent.sdk.client.read.getDialog(), messages: sdkEvent.sdk.client.read.takeMessages() };
    } catch { /* logged out */ }
    return { ...summary, world };
  };

  tool(
    "execute_code",
    "Run JavaScript against the player SDK as an async function body; `return` a value to see it. In scope: sdk with four groups (plugins/player-sdk/API.md lists each; read one group at a time): sdk.client.read (raw reads: getState, getPlayer, getInventory, findNearbyNpc/Loc, getGroundItems, getDialog, getChat, takeMessages, ...), sdk.client.write (one client click each: send, walk, interactNpc/Loc, useItem, ...), sdk.client.queries (derived reads: canAttack, maxHit, findPath, planTravel, bestTool, ...), sdk.client.actions (composed writes: walkTo, interactNpc/Loc, talkTo, navigateDialog, openBank, withdrawItem, depositItem, buyFromShop, attack, eatFood, chopTree, mineRock, fish, placeGEOffer, trade, ...; and the waits: waitForTicks, waitForCondition, waitForSettle, checkpoint), sdk.admin (prototyping only, never in a saved script, plan or draft: server reads of any player, setup(handle, accountSetup), ...), sdk.plan (prototype plans and triggers: list, defineTrigger, ...), log(...), params, state (kept between runs). There is no separate actions variable. A new run for the same player stops the running one. Waits for the end up to waitSeconds; a longer run keeps going (see execution_status).",
    {
      player, code: z.string().min(1), params: z.record(z.any()).default({}),
      waitSeconds: z.number().min(0).max(MAX_WAIT_SECONDS).default(DEFAULT_WAIT_SECONDS),
      timeoutSeconds: z.number().min(1).max(3600).default(600),
      then: z.enum(["script", "hold"]).default("script")
        .describe("On a bot: what it does when the code ends. script = carry on with its script (held meanwhile); hold = stand still until release_bot"),
      sandboxed: z.boolean().default(false)
        .describe("Run it untrusted: in an isolate with only sdk (read, write, queries, actions)/log/params/state, no sdk.admin and no server access"),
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
    "The bot scripts (plugins/bots/bot-scripts/*.script.js, and any a plugin registers): id, name, description and parameters with their types and defaults. Run one with bot_plan op run; combine several with the combo script. Every script also has a solo plan <script>_solo (list_bot_plans).",
    {},
    async () => {
      const event = {};
      emit("sdk:scripts", event);
      return event.scripts ?? [];
    },
  );

  // Every BotScripts bot, however it was deployed (startup, ::bot, here, a plan), through
  // the BotScripts plugin's one control surface (plugins/bots/Control.Bots.js).
  const control = (action, args = {}) => {
    const event = { action, ...args };
    emit("bots:control", event);
    if (event.error) throw new Error(event.error);
    if (event.result === undefined) throw new Error("The BotScripts plugin is not loaded");
    return event.result;
  };

  tool(
    "define_script",
    "A draft script, in memory only: try a bot script as a plan row without a server restart or a file. `code` is an async function body like execute_code's (sdk, log, params, state; it runs on one player; actions are sdk.client.actions). `params` (optional) are the script's parameters like a script file's: { name: { type: number|string|boolean|choice, label?, default?, choices?, min?, max? } }. Use it as a row's `script` in bot_plan op run (inline plan or rows); define it again with the same id to change it live (the bots running it start again with the new code). It shows in list_scripts with draft: true, is gone after a restart and cannot be in a saved plan (bot_plan op save refuses it): when it works, write it as plugins/bots/bot-scripts/<Name>.script.js and call reload_scripts.",
    {
      id: z.string().describe("1-48 lowercase letters, digits or _, starting with a letter"),
      name: z.string().optional(), description: z.string().optional(),
      params: z.record(z.any()).optional(),
      code: z.string().min(1),
    },
    async ({ id, name, description, params, code }) => control("draft-define", { id, name, description, params, code }),
  );

  tool(
    "remove_script",
    "Remove a draft script (define_script). Refused while bots run it (stop their plan first) and for script files.",
    { id: z.string() },
    async ({ id }) => control("draft-remove", { id }),
  );

  tool(
    "reload_scripts",
    "Load the bot script files (plugins/bots/bot-scripts, helper files too) and the shipped plan files (plugins/bots/plans) again without a server restart, after adding, changing or deleting one. Bots on a changed script stay logged in and start it again with their parameters; other bots play on, and a run on a real player keeps the version it started on. Answers changed, added, removed (script ids), restarted (bots), problems and plans: { changed, added, removed, running (runs that keep the old plan until you stop and run them again), edited (an edit saved on this server still wins over the file) }. When a file does not load or a script or plan is not valid it fails with the reason and nothing changes. A file takes over a draft with the same id. SDK changes still need a restart.",
    {},
    async () => control("scripts-reload"),
  );

  tool(
    "list_bots",
    "Every BotScripts bot in the world: its script and parameters, what is running on it (a takeover by execute_code/bot_plan op run). filter matches any text in a row. A bot still logging in shows state \"logging in\".",
    { filter: z.string().optional() },
    async ({ filter }) => control("list", { filter, pending: true }),
  );

  const ACCOUNT_SETUP = `Account setup: {"location":[3222,3218,0], "skills":{"woodcutting":30,"attack":{"xp":1000000}}, "boosts":{"strength":118}, "inventory":["Bronze axe",["Logs",5],{"item":995,"amount":1000,"slot":27},{"item":"Lobster","amount":50,"noted":true}], "equipment":["Rune scimitar"], "bank":[["Coins",100000]], "quests":{"Cook's Assistant":"complete","Dragon Slayer I":3,"all":"complete"}, "spellbook":"ancient", "hitpoints":50, "prayer":43, "runEnergy":100, "specialEnergy":100, "running":true, "autoRetaliate":false, "skull":"white", "heal":true, "cure":true, "poison":6, "venom":false, "disease":false, "poisonImmunity":360, "godmode":{"health":true,"prayer":true,"run":true,"runes":true,"special":true,"noclip":false,"invisible":false}, "appearance":{"gender":"female","kits":{"hair":48,"torso":57},"colors":{"skin":3}}, "varps":{"281":1000}, "varbits":{"soul_wars_finished_tutorial":1}, "attributes":{"warriors-guild:basement-unlocked":true}, "replace":["inventory","equipment","bank"] or "all"}. Items by name or id; quests complete, started, reset or a stage; varps/varbits by id or cache name; skull white, red or false; heal restores every level, energy and cures; cure ends poison, venom, disease, freeze and stun; poison/disease take a first hit or false, venom true or false, poisonImmunity seconds; godmode turns the session testing modes (infinite hitpoints, prayer, run, runes, special attack; noclip; invisible) on or off until logout; appearance changes the looks (gender; kits: hair, beard, torso, arms, hands, legs, feet, -1 none; colors: hair, torso, legs, feet, skin; a list in that order also works); attributes are plugin state (null clears); replace empties a section first (default adds). Checked whole: an invalid setup changes nothing. The format's reference is the comment atop plugins/accounts/setup/Setup.AccountSetup.js; applying it calls the shared account actions (Actions.AccountSetup.js), as ::commands and sdk.admin.setup do.`;
  const accountSetup = z.record(z.any());

  const tile = z.object({ x: z.number().int(), y: z.number().int(), z: z.number().int().default(0) });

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
    "Bot plans: named sets of bot deployments (script, count, params, location) that start and stop together (castle-wars fills both Castle Wars teams). Each with its rows, where it comes from (default: shipped in plans/plans.json; saved; edited), its running copies (`instances`: castle-wars_1... with their bots and the `trigger` each waits for, null when it ran now) and its default `trigger` if it has one. Triggers (the minigames': a real player waiting) are what a run waits for; bot_plan op triggers lists them.",
    {},
    async () => control("plans"),
  );

  tool(
    "bot_plan",
    `Everything with bot plans (sdk.plan; every deployment is a plan's): run, save, get, update, delete, preview, parameters, params, stop, stop_all, triggers.
run: nothing saved, a copy that shows in list_bot_plans and the ::bots Running tab, ended with op stop. Three ways: (1) \`id\`: a saved plan (\`variables\`, \`rows\` for this run only, \`trigger\` an id or "now", \`ask\`; \`players\` runs a solo plan on one online player; a plan with a trigger waits for it and logs bots in as it fires, one with none logs in at once). (2) \`plan\`: a plan inline as save takes it ({ id, rows, variables?, trigger?, category? }), run without saving; change it live (op params, define_script), then keep it with op save { run }. (3) \`script\`: one script alone: \`player\`/\`players\` (online players, yours too, one solo run each; replaces what that player was running) or \`count\` and \`location\` (new bots), with \`params\`, \`setup\`, \`trigger\`, \`names\`; leave \`script\` out with players and a setup to only set them up. Rows without a location log in at \`location\`. Account setup: ${ACCOUNT_SETUP}
save: keep a plan (shows in list_bot_plans and ::bots, survives a restart). \`plan\`: { id, name?, description?, category?, rows: [{ script, count, params?, location?, setup?, onDeath? } or { script?, players: [names], params?, setup?, onDeath? }] (1-12), variables?, onDeath? (the default for rows without their own: a list of \"regear\" (the row's setup again), { restock: <an account setup> }, \"return\" (back to the row's location), \"stop\" (last); run by the plan once a bot is back up after dying, never by a script), trigger?: { id, ask?, question?, args? } } (fill-areas takes \`args\`: { areas: [{ box, plane?, match?, at?, perTick?, playing?, minimum? }], scope? }); or \`run\` (a run's name, e.g. run-swarm-3) with \`id\` (the new plan's id), \`name?\`, \`description?\`, \`category?\`: saves that run with its rows as they are now (live params included). A plan using a define_script draft is refused: make the script a file first.
get: one plan's definition, its runs and \`parameters\`. parameters: every row's script parameters with values, given \`variables\` and \`rows\` as run would take them. params: change a RUN's script parameters live (\`id\` a run name like castle-wars_1 or a plan id for every copy; \`params\` merged unless \`replace\`; \`rowIndexes\`/\`bots\` narrow it): scripts with \`onParams\`/\`liveParams\` take them without restarting, others start again (\`restart: true\` forces it); the saved plan is unchanged. update: \`changes\` over the plan (name, description, rows, variables merged with null removing, trigger or null, onDeath or null); running copies change only with \`applyToRuns: true\` (rows matched by index). preview: what a run would do, same arguments as run. triggers: what a run can wait for (with \`script\`, those one script can). stop: a copy (plan_1) or every copy of a plan; stop_all: everything. Every script has a solo plan <script>_solo (run it on new bots or one player; a plan of several bots takes no \`players\`). Plans have a \`category\` (skilling, combat, quests, minigames, world, tools), scripts none. Triggers live with plans, never in a script.`,
    {
      op: z.enum(["get", "update", "delete", "preview", "parameters", "params", "stop", "stop_all", "triggers", "run", "save"]),
      id: z.string().optional().describe("The plan id (every op but save and triggers)"),
      script: z.string().optional().describe("For triggers: only the triggers this script can wait for"),
      params: z.record(z.any()).optional().describe("For params: the new script parameters, merged with the current ones unless replace"),
      rowIndexes: z.array(z.number().int().min(0)).max(12).optional().describe("For params: only these rows of the run (0 is the first)"),
      bots: z.array(z.string()).max(100).optional().describe("For params: only these bots (the run's rows stay as they are)"),
      replace: z.boolean().optional().describe("For params: replace the parameters instead of merging"),
      restart: z.boolean().optional().describe("For params: start the scripts again even if they take parameters live"),
      applyToRuns: z.boolean().optional().describe("For update: also change the plan's running copies live (rows matched by index: bots join, leave, restart, or only get new script parameters; a run waiting for its trigger takes the new rows and trigger). Without it running copies are not changed"),
      changes: z.record(z.any()).optional().describe("For update: { name?, description?, rows?, variables?, trigger?, onDeath? (null removes), category? } over the current plan"),
      players: z.array(z.string()).max(100).optional().describe("For preview and deploy of a solo plan (exactly one bot): run it on this one online player instead of a new bot (a real player too, your own included); a plan of several bots refuses it"),
      location: z.object({ x: z.number().int(), y: z.number().int(), z: z.number().int().default(0) }).optional().describe("For preview and deploy: where rows without a location log in"),
      plan: z.record(z.any()).optional().describe("For save: the plan. It may declare `variables` ({ name: { type: number|string|boolean|choice, label?, default, choices?, min?, max? } }); a row's count or a param value can then be \"$name\", and so can the trigger's args, ask, question and (a choice variable) its id; or `trigger: \"$name\"` with an object variable { id: choice, ask, question, args } makes the whole trigger one setting. A row can be a group { name?, id?, variables?, rows: [...] } nested up to 6 deep; a group or row may declare its own `variables`, the innermost wins; a variable can also be a tile {x,y,z}, a box [x0,y0,x1,y1], an object {fields:{name:spec}} or a list {item:spec,min,max}, and \"$name.field\" / \"$name.1.field\" reads a part of one; a run sets one as \"<id or path>.<name>\" (e.g. \"squad.n\")."),
      trigger: z.string().optional().describe("For preview and deploy: a trigger's id to wait for (default: the plan's own), or \"now\" to log the bots in at once"),
      ask: z.boolean().optional().describe("For deploy with a trigger: ask the waiting player \"Fill the game with bots?\" first (default: the trigger's own setting)"),
      variables: z.record(z.any()).optional().describe("For preview, parameters and deploy: values for the plan's variables (bot_plans lists them), e.g. { skillers: 20, where: \"here\" }; the rest keep their defaults"),
      rows: z.array(z.record(z.any())).max(12).optional().describe("For preview, parameters and run: the plan's rows as this run uses them (script parameters changed, say); the plan itself is unchanged"),
      player: z.string().optional().describe("For run: one online player who runs it (shorthand for players: [player]); a run on a player replaces what that player was running"),
      count: z.number().int().min(1).max(100).optional().describe("For run: new bots to log in (with location); with a trigger: how many players it fills to"),
      names: z.array(z.string()).optional().describe("For run: usernames for new bots, in order; generated when left out"),
      setup: z.union([accountSetup, z.literal("default"), z.array(z.union([accountSetup, z.literal("default")]))]).optional()
        .describe("For run: the account setup applied first. New bots always get the script's default plan (default-<script>) before it; players only when you say \"default\" (or [\"default\", {...}])"),
      run: z.string().optional().describe("For save: a run's name to save as a plan (with `id`, the new plan's id)"),
      name: z.string().optional().describe("For save with run: the new plan's name"), description: z.string().optional().describe("For save with run: its description"),
      category: z.string().optional().describe("For save with run: its category"),
      minutes: z.number().positive().max(1440).optional().describe("For run on players: how long the run on each player lasts (a player run otherwise stops after 10 minutes); a plan's player row takes the same field"),
      brain: z.union([z.literal("llm"), z.record(z.any())]).optional().describe("For run with a script: grant the run's bots or players a model (sdk.plan.brain.grant), \"llm\" or { persona, tools?: [\"<group>_<method>\", ...] (default: reads, queries, write_say, getting about, combat, skilling, waits), model?, limits?: { timeoutMs, minIntervalMs, maxCallsPerMinute, tokenBudget, maxSteps, ... } }. A plan row takes the same `brain`. The script asks the model itself (sdk.llm, saved scripts only, e.g. llm_chat); the model acts only through that bot's client groups and fails closed. The grant ends when the plan stops."),
    },
    async ({ op, id, script, params, rowIndexes, bots, replace, restart, location, plan, variables, ask, trigger, changes, players, rows, applyToRuns, player: one, count, names, setup, run, name, description, category, brain, minutes }) => {
      const current = () => {
        const found = control("plans").find((entry) => entry.id === String(id ?? "").toLowerCase());
        if (!found) throw new Error(`No plan '${id}'`);
        return found;
      };
      switch (op) {
        case "get": return { ...current(), parameters: control("plan-parameters", { id }) };
        case "update": return control("plan-update", { id, changes: changes ?? {}, applyToRuns: applyToRuns === true });
        case "triggers": return script ? control("script-triggers", { script }) : control("triggers");
        case "stop_all": return control("plan-stop-all", {});
        case "parameters": return control("plan-parameters", { id, variables, rows });
        case "params": return control("plan-params", { id, params, rows: rowIndexes, bots, replace, restart });
        case "preview": return control("plan-preview", { id, location, variables, rows, trigger, ask, players: players?.length ? players : undefined });
        case "run": {
          const who = players?.length ? players : one ? [one] : undefined;
          if ([id, plan, script].filter(Boolean).length > 1) throw new Error("Give one of id (a saved plan), plan (an inline one) or script");
          if (plan) return control("plan-run", { plan, location, variables, trigger, ask, source: "mcp" });
          if (id) {
            // A saved plan's rows carry their own setup; a setup given here is for the named players, applied first (it was dropped).
            if (setup && !who) throw new Error("setup with a saved plan applies to players: give player(s), or put the setup on the plan's rows");
            const setUp = setup ? control("script-run", { setup, players: who, source: "mcp" }) : null;
            if (setUp && setUp.ok === false) return setUp;
            if (minutes && !who) throw new Error("minutes is for a run on players: give player(s)");
            const deployed = control("plan-deploy", { id, location, variables, rows, trigger, ask, players: who, ...(minutes ? { minutes } : {}), source: "mcp" });
            return setUp ? { ...deployed, setUp: [...(setUp.setUp ?? []), ...(deployed.setUp ?? [])], problems: [...(setUp.problems ?? []), ...(deployed.problems ?? [])] } : deployed;
          }
          if (!who && !location && !trigger) throw new Error("Give player(s), or count and location for new bots");
          return control("script-run", { script, params: params ?? {}, names, setup, players: who, trigger, ask, count: who ? undefined : trigger ? count : count ?? 1, location, brain, ...(minutes ? { minutes } : {}), source: "mcp" });
        }
        case "save": {
          if (!!plan === !!run) throw new Error("Give plan (to save) or run (to save a run as a plan)");
          if (plan) return control("plan-save", { plan });
          if (!id) throw new Error("Give the new plan's id");
          return control("plan-save-run", { run, id, name, description, category });
        }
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
