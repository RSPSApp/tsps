"use strict";

// Skilling routines (data/skilling-routines.json): a routine is a template's steps with its
// fields filled in, e.g. chop until the inventory is full, then drop, sell or burn the logs. This
// runs one for a bot, a step at a time, from the skilling script's tick:
//
// - a step's `update(ctx)` answers "running", "success" (on to the next step), "wait" (skip
//   ctx.waitTicks turns) or "failed" (the routine starts over after a cool-down);
// - `choose` picks one of its weighted step lists each time it starts, `orElse` runs a fallback
//   when its step fails;
// - a step that makes no progress (no item, no experience, no walking) for its stall time fails.
//
// SDK only: the steps act through the bot's clicks and read through sdk.server.

const fs = require("fs");
const path = require("path");
const { server, data } = require("../pvp/Game.PlayerScripts");
const { createInteractObjectAction } = require("./InteractObject.PlayerScripts");
const { createFishAction } = require("./Fish.PlayerScripts");
const { createCookAction } = require("./Cook.PlayerScripts");
const { createLightFireAction } = require("./LightFire.PlayerScripts");
const { createSmeltAction } = require("./Smelt.PlayerScripts");
const { createBankAction } = require("./Bank.PlayerScripts");
const { createSellItemsAction } = require("./SellItems.PlayerScripts");
const { createDropItemsAction } = require("./DropItems.PlayerScripts");
const { createEnsureItemAction } = require("./EnsureItem.PlayerScripts");
const { createEquipToolAction } = require("./EquipTool.PlayerScripts");

const ROUTINES_FILE = path.join(__dirname, "data", "skilling-routines.json");
const STALL_MS = 120_000;
const FAILURE_COOLDOWN_MS = 5_000;

/** Human pacing (the "human" pace): pauses between steps and a few drops a tick, as a player. */
const HUMAN_PACING = Object.freeze({ actionPauseMs: [600, 2400], dropsPerTick: [1, 2] });

let routines = null;
function routineData() {
  routines ??= JSON.parse(fs.readFileSync(ROUTINES_FILE, "utf8"));
  return routines;
}

/** Every routine: `{ id, skill, level, capacity }`. */
function listRoutines() {
  return routineData().routines.map((routine) => {
    const merged = merge(routine);
    const skill = merged.requires?.find((rule) => rule.skill)?.skill ?? null;
    return { id: routine.id, skill: skill?.id ?? null, level: Number(skill?.min ?? 1), mode: merged.mode ?? null };
  });
}

// "$name" fields: a string that is exactly one field takes the field's value whole (a list stays a list).
function applyFields(value, fields) {
  if (typeof value === "string" && value.startsWith("$")) return fields[value.slice(1)] ?? null;
  if (Array.isArray(value)) return value.map((entry) => applyFields(entry, fields)).flat();
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, applyFields(entry, fields)]));
  }
  return value;
}

function merge(routine) {
  const template = routine.template ? routineData().templates[routine.template] : null;
  if (routine.template && !template) throw new Error(`[skilling] unknown template '${routine.template}'`);
  return applyFields(template ? { ...template, ...routine } : routine, routine.fields ?? {});
}

/** An item named in a routine ("raw_shrimps", "Bronze bar") as its id; ids pass through. */
function itemId(name) {
  if (Number.isInteger(name)) return name;
  if (name == null) return null;
  return data().items[String(name).trim().toUpperCase().replace(/[\s-]+/g, "_")] ?? null;
}
const itemIds = (names) => (Array.isArray(names) ? names : names == null ? [] : [names]).map(itemId).filter(Number.isInteger);

function compileStep(spec) {
  if (spec.orElse) {
    const { orElse, ...primary } = spec;
    return orElseStep(compileStep(primary), compileStep(orElse));
  }
  switch (spec.type) {
    case "choose": return chooseStep(spec);
    case "interactObject": return createInteractObjectAction(spec);
    case "fish": return createFishAction({ ...spec, bait: spec.bait ? itemId(spec.bait) : null });
    case "cook": return createCookAction(spec);
    case "lightFire": return createLightFireAction(spec);
    case "smelt": return createSmeltAction(spec);
    case "bank": return createBankAction({
      ...spec,
      itemIds: itemIds(spec.itemIds),
      withdraw: (spec.withdraw ?? []).map((entry) => ({ item: itemId(entry.item), amount: Math.max(1, Math.floor(Number(entry.amount ?? 1))) }))
        .filter((entry) => Number.isInteger(entry.item)),
    });
    case "sellItems": return createSellItemsAction({ ...spec, itemIds: itemIds(spec.itemIds) });
    case "dropItems": return createDropItemsAction({ ...spec, itemIds: itemIds(spec.itemIds) });
    case "ensureItem": return createEnsureItemAction({ ...spec, item: itemId(spec.item) });
    case "equipTool": return createEquipToolAction(spec);
    default: throw new Error(`[skilling] unknown step type '${spec.type}'`);
  }
}

// Per-bot data of a composite step, kept on the step.
function perBot(step, bot, create) {
  step.bots ??= new WeakMap();
  let entry = step.bots.get(bot);
  if (!entry) step.bots.set(bot, (entry = create()));
  return entry;
}

/** Between steps: the next one must not inherit this one's walk, nor an interface it left open. */
function settle(ctx) {
  const S = server();
  S.clearMove(ctx.player);
  S.client(ctx.player).sendCloseModal?.();
}

function chooseStep(spec) {
  const options = (spec.options ?? [])
    .map((option) => ({ weight: Math.max(0, Number(option.weight ?? 1)), steps: (option.actions ?? []).map(compileStep) }))
    .filter((option) => option.weight > 0 && option.steps.length > 0);
  if (!options.length) throw new Error("[skilling] choose needs options with a weight and steps");
  const total = options.reduce((sum, option) => sum + option.weight, 0);
  const step = {
    id: "choose",
    update(ctx) {
      const bot = perBot(step, ctx.player, () => ({ option: null, index: 0 }));
      if (!bot.option) {
        let roll = Math.random() * total;
        bot.option = options.find((option) => (roll -= option.weight) < 0) ?? options[options.length - 1];
        bot.index = 0;
      }
      const current = bot.option.steps[bot.index];
      const result = current.update(ctx);
      if (result === "success") {
        current.stop?.(ctx);
        settle(ctx);
        bot.index += 1;
        if (bot.index < bot.option.steps.length) return "running";
        bot.option = null;
        return "success";
      }
      if (result === "failed") {
        current.stop?.(ctx);
        bot.option = null;
      }
      return result;
    },
    stop(ctx) {
      const bot = perBot(step, ctx.player, () => ({ option: null, index: 0 }));
      bot.option?.steps[bot.index]?.stop?.(ctx);
      bot.option = null;
    },
    madeProgress(ctx) {
      const bot = perBot(step, ctx.player, () => ({ option: null, index: 0 }));
      return bot.option?.steps[bot.index]?.madeProgress?.(ctx) === true;
    },
  };
  return step;
}

function orElseStep(primary, fallback) {
  const step = {
    id: primary.id,
    update(ctx) {
      const bot = perBot(step, ctx.player, () => ({ fallingBack: false }));
      if (!bot.fallingBack) {
        const result = primary.update(ctx);
        if (result !== "failed") return result;
        primary.stop?.(ctx);
        server().clearMove(ctx.player);
        bot.fallingBack = true;
      }
      const result = fallback.update(ctx);
      if (result !== "running") {
        fallback.stop?.(ctx);
        bot.fallingBack = false;
      }
      return result;
    },
    stop(ctx) {
      const bot = perBot(step, ctx.player, () => ({ fallingBack: false }));
      (bot.fallingBack ? fallback : primary).stop?.(ctx);
      bot.fallingBack = false;
    },
    madeProgress(ctx) {
      const bot = perBot(step, ctx.player, () => ({ fallingBack: false }));
      return (bot.fallingBack ? fallback : primary).madeProgress?.(ctx) === true;
    },
  };
  return step;
}

const compiled = new Map();
/** The routine's steps, compiled once and shared by every bot that runs it (steps keep per-bot data). */
function compileRoutine(id) {
  if (compiled.has(id)) return compiled.get(id);
  const routine = routineData().routines.find((entry) => entry.id === id);
  if (!routine) throw new Error(`No skilling routine '${id}'; routines: ${routineData().routines.map((entry) => entry.id).join(", ")}`);
  const merged = merge(routine);
  const result = {
    id,
    mode: merged.mode ?? null,
    steps: (merged.actions ?? []).map(compileStep),
    skill: merged.requires?.find((rule) => rule.skill)?.skill ?? null,
    stallMs: STALL_MS,
    failureCooldownMs: Number(merged.failureCooldownSeconds ?? FAILURE_COOLDOWN_MS / 1000) * 1000,
  };
  compiled.set(id, result);
  return result;
}

/** What the bot's progress looks like: where it stands, what it carries, its experience. */
function progressSignature(S, bot) {
  const at = S.location(bot);
  return `${at?.x},${at?.y},${at?.z}|${S.inventory(bot).map((item) => (item ? `${item.id}x${item.amount}` : "")).join(",")}`;
}

/**
 * One bot's run of a routine. `turn(nowMs)` plays one turn and answers "running", or "failed" when
 * the routine failed and is cooling down before it starts over. `home` is where its gathering spots
 * are looked for; `pace` is "bot" (a step every tick) or "human".
 */
function createRoutineRun(routine, bot, { home, pace = "bot" } = {}) {
  const S = server();
  const pacing = pace === "human" ? HUMAN_PACING : null;
  const run = { index: 0, restUntil: 0, waitTurns: 0, lastProgressAt: 0, signature: null, failures: 0 };
  const ctx = {
    player: bot,
    state: { home },
    frame: run,
    brain: { pacing, movedSinceLastTick: () => run.moved === true },
    nowMs: 0,
    waitTicks: 1,
  };
  const step = () => routine.steps[run.index];
  const rest = (range, nowMs) => {
    if (!range) return;
    run.restUntil = nowMs + range[0] + Math.random() * Math.max(0, range[1] - range[0]);
  };

  function fail(nowMs) {
    step()?.stop?.(ctx);
    settle(ctx);
    run.index = 0;
    run.failures += 1;
    run.restUntil = nowMs + routine.failureCooldownMs;
    run.lastProgressAt = run.restUntil;
    return "failed";
  }

  return {
    ctx,
    get stepId() { return step()?.id ?? null; },
    get failures() { return run.failures; },
    turn(nowMs) {
      ctx.nowMs = nowMs;
      if (!run.lastProgressAt) run.lastProgressAt = nowMs;
      const signature = progressSignature(S, bot);
      run.moved = signature !== run.signature;
      run.signature = signature;
      if (nowMs < run.restUntil) return "running";
      if (run.waitTurns > 0) {
        run.waitTurns -= 1;
        return "running";
      }
      const current = step();
      let result;
      try {
        result = current.update(ctx);
      } catch (error) {
        S.log("player_scripts_routine_step_failed", { routine: routine.id, step: current.id, error: error.message });
        result = "failed";
      }
      if (result === "success") {
        current.stop?.(ctx);
        settle(ctx);
        run.failures = 0;
        run.lastProgressAt = nowMs;
        run.index = (run.index + 1) % routine.steps.length;
        rest(pacing?.actionPauseMs, nowMs);
        return "running";
      }
      if (result === "failed") return fail(nowMs);
      if (result === "wait") {
        run.waitTurns = Math.max(1, Number(ctx.waitTicks ?? 1)) - 1;
        ctx.waitTicks = 1;
      }
      if (run.moved || current.madeProgress?.(ctx) === true) run.lastProgressAt = nowMs;
      else if (nowMs - run.lastProgressAt > routine.stallMs) return fail(nowMs);
      return "running";
    },
    stop() {
      step()?.stop?.(ctx);
    },
  };
}

module.exports = { listRoutines, compileRoutine, createRoutineRun, itemId };
