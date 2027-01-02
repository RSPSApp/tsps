"use strict";

// Plan triggers (sdk.plan.defineTrigger): when a running plan logs its bots in. A plan (Plans.PlayerSdk) is run now,
// or with a trigger: then nothing logs in until the trigger sees what it waits for (a real
// player in the Castle Wars waiting room, on a Pest Control lander...), and its bots leave again
// when no one is left. Every run is a copy of the plan (castle-wars_1) with a trigger of its own, so
// two runs of one plan simply both fill their game: nothing runs, nothing happens.
//
//   defineTrigger({
//     id, name, description,
//     question,                        what an "ask first" plan asks the waiting player
//     every: 1,                        run every N game ticks
//     check(args) { ... },             throws unless a plan's `args` for it are good (optional)
//     run(t) { ... },                  decide: t.deploy({ row, params, at }), t.remove(name)
//   })
//
// `t` hands the decision what it needs and nothing else: the plan's rows (variables filled in: a
// row's count is how many players the trigger fills to), the real players and every player in a
// box, the bots this plan's trigger logged in (with their row, where they stand and their params),
// `wants(players)` (whether those real players want bots: always yes unless the plan asks first;
// then each is asked once while they wait, through the host's prompt), a deploy and a remove.
//
// Triggers are part of plans, never a player's brain: they read the world as anyone could and ask
// sdk.plan to log bots in or out. The bots themselves are plain players running their script. The
// triggers there are live in the plans' own JSON (`uses: "fill-areas"` with `args`, FillAreas.PlayerSdk) and are registered when the
// shipped plans load (sdk.plan.configure); a content plugin never defines one and a script never carries one.

const Llm = require("./Llm.PlayerSdk");

const SOURCE = "trigger:";
// One line of the chatbox: keep a question short (about 40 characters).
const QUESTION = "Fill the game with bots?";
const YES = "Yes, add bots.";
const NO = "No, players only.";

const registry = new Map();
/** Per running copy (castle-wars_1): answers (player -> asked|yes|no), seen this pass. */
const records = new Map();
let ticks = 0;

function defineTrigger({ id, name, description = "", question = QUESTION, every = 1, check = null, args = null, run }) {
  if (!/^[a-z][a-z0-9-]{0,47}$/.test(String(id ?? ""))) throw new Error(`Trigger ids are lowercase letters, digits and -: '${id}'`);
  if (typeof run !== "function") throw new Error(`Trigger ${id} needs run(t)`);
  const ticksEvery = Math.max(1, Math.floor(Number(every) || 1));
  return Object.freeze({ id, name: String(name ?? id), description: String(description), question: String(question), every: ticksEvery, check: typeof check === "function" ? check : null, args: args ? JSON.parse(JSON.stringify(args)) : null, run });
}

function registerTrigger(trigger) {
  registry.set(trigger.id, trigger);
  return trigger;
}

/** A trigger whose plan is gone can no longer be named. */
function unregisterTrigger(id) {
  registry.delete(id);
}

/** Every trigger a plan can name. */
function list() {
  return [...registry.values()].map(({ id, name, description, question }) => ({ id, name, description, question }));
}

function triggerById(id) {
  return registry.get(String(id ?? "")) ?? null;
}

/** Inside [x0, y0, x1, y1] on plane z (z omitted: any plane). */
function inBox(tile, [x0, y0, x1, y1], z) {
  return !!tile && tile.x >= x0 && tile.x <= x1 && tile.y >= y0 && tile.y <= y1 && (z == null || (tile.z ?? 0) === z);
}

const sourceOf = (planId) => `${SOURCE}${planId}`;

/** Whether a bot was logged in by a trigger (it leaves once its script finishes: its game is over). */
function isTriggerSource(source) {
  return typeof source === "string" && source.startsWith(SOURCE);
}

function recordOf(name) {
  let record = records.get(name);
  if (!record) records.set(name, record = { answers: new Map(), seen: new Set() });
  return record;
}

/** The decision's view of the world for one running copy: { name, plan, trigger: { id, ask, question? }, rows, record (the run's) }. */
function context({ S, deps, run, trigger, record }) {
  const { name: runName, plan: planId, rows, record: planRecord } = run;
  const arming = run.trigger;
  const source = sourceOf(runName);
  const question = arming.question || trigger.question;
  // One draw per hotspot per trigger pass, even though deploy logs in one bot at a time.
  const draws = new Map();
  function nextTile(id) {
    if (!draws.has(id)) {
      const { polygonTiles, getWildernessHotspot } = require("./pvp/Hotspots.PlanPvp");
      draws.set(id, polygonTiles(getWildernessHotspot(id).area));
    }
    const tile = draws.get(id).next().value;
    if (!tile) throw new Error(`Hotspot '${id}' has no more valid PvP tiles`);
    return tile;
  }
  const bots = () => deps.entries()
    .filter((entry) => entry.source === source)
    .map((entry) => {
      const handle = S.playerNamed(entry.username);
      const online = !!handle && S.online(handle);
      const params = entry.player?.getAttribute?.("bots:params") ?? {};
      return {
        name: entry.username,
        row: planRecord.rowOf.get(entry.username) ?? null,
        params,
        at: online ? S.location(handle) : null,
        instanced: handle ? S.instance(handle) != null : false,
        online,
      };
    });
  const t = {
    tick: ticks,
    /** The plan's own arguments for its trigger (its JSON `args`). */
    args: arming.args ?? trigger.args ?? {},
    plan: planId,
    instance: runName,
    rows: rows.map((row, index) => ({ index, script: row.script, count: row.count, params: { ...(row.params ?? {}) }, location: row.location ?? null })),
    /** Real players (not bots, client connected) standing in a box on plane z. */
    realPlayersIn(box, z) {
      return S.realPlayers().filter((player) => inBox(S.location(player), box, z)).map((player) => ({ name: S.name(player), at: S.location(player), bot: false }));
    },
    /** Every player (bots too) standing in a box on plane z. */
    playersIn(box, z) {
      return S.allPlayers().filter((player) => inBox(S.location(player), box, z)).map((player) => ({ name: S.name(player), at: S.location(player), bot: S.isBot(player) }));
    },
    bots,
    inBox,
    /**
     * Whether these real players want bots. A plan that does not ask first: yes. One that does asks
     * each of them once while they wait (when nothing else is open on their screen) and says yes
     * once one of them answered yes. A player who leaves is forgotten: the next wait asks again.
     */
    wants(players) {
      const real = (players ?? []).filter((player) => player && !player.bot);
      if (!arming.ask) return real.length > 0;
      for (const { name } of real) {
        record.seen.add(name);
        if (record.answers.has(name)) continue;
        const shown = deps.ask(name, question, [
          { label: YES, then: () => record.answers.has(name) && record.answers.set(name, "yes") },
          { label: NO, then: () => record.answers.has(name) && record.answers.set(name, "no") },
        ]);
        if (shown) record.answers.set(name, "asked");
      }
      return real.some(({ name }) => record.answers.get(name) === "yes");
    },
    /** Logs one bot in on row `row` (its script, params, prefix and setup), `params` over the row's, at `at` or the row's place. */
    deploy({ row = 0, params = {}, at = null } = {}) {
      const given = rows[row];
      if (!given) return null;
      try {
        const where = at ?? (given.spawnHotspot ? nextTile(given.spawnHotspot) : given.location);
        if (!where) return null;
        const { spawned } = deps.deployBots({
          script: given.script, count: 1, params: { ...(given.params ?? {}), ...params }, location: where, setup: given.setup,
          prefix: given.prefix ?? "Bot", source, activity: deps.activityOf(given.script),
        });
        const [name] = spawned ?? [];
        if (name) {
          planRecord.bots.push(name);
          planRecord.rowOf.set(name, row);
          if (given.brain) Llm.grant(name, given.brain, { by: planRecord.source }); // the row's model comes with its bots, however they log in
        } else S.log("bot_scripts_trigger_deploy_empty", { plan: planId, run: runName, trigger: trigger.id, row });
        return name ?? null;
      } catch (error) {
        S.log("bot_scripts_trigger_deploy_failed", { plan: planId, run: runName, trigger: trigger.id, error: error.message });
        return null;
      }
    },
    remove(name) {
      Llm.revoke(name, { by: planRecord.source });
      planRecord.rowOf.delete(name);
      planRecord.bots = planRecord.bots.filter((bot) => bot.toLowerCase() !== String(name).toLowerCase());
      try {
        deps.removeBot(name);
        return true;
      } catch {
        return false;
      }
    },
    /** A world config value (a minigame's own minimum players...). */
    config(key, fallback) {
      const value = S.config(key);
      return value === undefined || value === null ? fallback : value;
    },
  };
  return t;
}

/**
 * Once a game tick: each running copy's trigger that is due. `deps.running()` gives [{ name, plan,
 * trigger, rows, record }] (Plans.triggered: the rows have the run's variables filled in);
 * `deps.entries()` the host's bots; `deps.deployBots`, `deps.removeBot`, `deps.ask(name, question,
 * answers)` and `deps.activityOf(script)`.
 */
function tick(deps) {
  ticks += 1;
  const S = deps.S;
  const live = new Set();
  for (const run of deps.running()) {
    live.add(run.name);
    const trigger = triggerById(run.trigger?.id);
    if (!trigger || ticks % trigger.every !== 0) continue;
    const record = recordOf(run.name);
    record.seen.clear();
    try {
      trigger.run(context({ S, deps, run, trigger, record }));
    } catch (error) {
      S.log("bot_scripts_trigger_failed", { plan: run.plan, run: run.name, trigger: trigger.id, error: error.message });
    }
    // Who is no longer waiting is forgotten: their next wait asks again.
    for (const name of record.answers.keys()) if (!record.seen.has(name)) record.answers.delete(name);
  }
  for (const name of records.keys()) if (!live.has(name)) records.delete(name);
}

/** A run stopped (or its plan deleted): the bots its trigger logged in log out. */
function stop(runName, { entries, removeBot }) {
  const source = sourceOf(runName);
  const removed = [];
  for (const entry of entries().filter((candidate) => candidate.source === source)) {
    try {
      removeBot(entry.username);
      removed.push(entry.username);
    } catch {
      // gone already
    }
  }
  records.delete(runName);
  return removed;
}

function reset() {
  records.clear();
  ticks = 0;
}

module.exports = {
  defineTrigger, registerTrigger, unregisterTrigger, list, triggerById, tick, stop, isTriggerSource, sourceOf, inBox, reset,
  QUESTION, YES, NO, _test: { records, context, recordOf },
};
