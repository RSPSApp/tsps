/**
 * What the Cooking units share: the foods, doughs, recipes and wines
 * (plugins/skills/data/cooking.json, by cache gameval), the level and cape checks, message and
 * varbit helpers, and a keyed step runner a click or walk cancels. See docs/cooking.md.
 */
const { scheduledTicks } = require("../SkillActions");
const DATA = require("../data/cooking.json");

let api = null;
let core = null;
let cookablesByRaw = null;
let recipesByIngredient = null;
let recipesByProduct = null;
let doughs = null;
let wines = null;
let sinewByRaw = null;

function init(pluginApi) {
  api = pluginApi;
  core = api.core;
}

function gameval(kind, name) {
  const { CacheDefinitions } = core;
  const lookup = { obj: CacheDefinitions.getObjId, seq: CacheDefinitions.getSeqId, spotanim: CacheDefinitions.getSpotanimId, loc: CacheDefinitions.getLocId }[kind];
  const id = lookup.call(CacheDefinitions, name);
  if (!Number.isInteger(id)) throw new Error(`[Cooking] unknown ${kind} gameval ${name}`);
  return id;
}

/** An obj gameval name, or a numeric item id for items the cache names ambiguously. */
const obj = (nameOrId) => typeof nameOrId === "number" ? nameOrId : gameval("obj", nameOrId);
/** A recipe's tool, carried but not used up: "knife" is any plain knife, anything else one obj. */
const tool = (name) => name === "knife" ? knives() : new Set([obj(name)]);
const ingredient = (entry) => Array.isArray(entry)
  ? { id: obj(entry[0]), count: entry[1] }
  : { id: obj(entry), count: 1 };

function index() {
  if (cookablesByRaw) return;
  cookablesByRaw = new Map();
  for (const row of DATA.cookables) {
    if (!cookablesByRaw.has(obj(row.raw))) {
      cookablesByRaw.set(obj(row.raw), { ...row, raw: obj(row.raw), cooked: obj(row.cooked), burnt: obj(row.burnt),
        returnItem: row.returnItem === undefined ? undefined : obj(row.returnItem) });
    }
  }
  recipesByIngredient = new Map();
  recipesByProduct = new Map();
  for (const row of DATA.recipes) {
    const recipe = {
      ...row,
      productId: obj(row.product),
      ingredients: row.ingredients.map(ingredient),
      returns: (row.returns ?? []).map(ingredient),
      productSlotId: row.productSlot === undefined ? undefined : obj(row.productSlot),
      linesByUsed: row.linesByUsed === undefined ? undefined
        : new Map(Object.entries(row.linesByUsed).map(([name, lines]) => [obj(name), lines])),
      tools: (row.tools ?? []).map(tool),
      wornTools: (row.wornTools ?? []).map(obj),
      failed: row.failed === undefined ? undefined : { ...row.failed, productId: obj(row.failed.product) },
      xp: row.xp ?? 0,
      timing: row.timing ?? [1, 2],
      // The loop a production relic batches ("skills:actions-per-cycle"): pies and pizzas are their own.
      kind: /pie|pizza/.test(row.product) ? "pie" : "make",
    };
    recipesByProduct.set(recipe.productId, recipe);
    for (const { id } of recipe.ingredients) {
      if (!recipesByIngredient.has(id)) recipesByIngredient.set(id, []);
      recipesByIngredient.get(id).push(recipe);
    }
  }
  const [flour, pot] = DATA.doughs.flour;
  doughs = {
    flourId: obj(flour),
    potId: obj(pot),
    waters: DATA.doughs.waters.map(([water, empty]) => ({ id: obj(water), emptyId: obj(empty) })),
    products: DATA.doughs.products.map((row) => ({ ...row, productId: obj(row.product) })),
  };
  wines = DATA.wines.map((row) => ({
    ...row, grapesId: obj(row.grapes), unfermentedId: obj(row.unfermented), wineId: obj(row.wine), badId: obj(row.bad),
  }));
  const { raws, product, burnt, level, xp, chance, message, burnMessage } = DATA.sinew;
  sinewByRaw = new Map(raws.map((raw) => [obj(raw), {
    level, xp, chance, message, burnMessage, name: "sinew", raw: obj(raw), cooked: obj(product), burnt: obj(burnt),
    sinew: true, rangeOnly: true, members: true,
  }]));
}

/**
 * Every food a fire or range cooks, by its raw item ({ raw, cooked, burnt, level, xp, chance, ... });
 * none before init. `chance` is the Wiki's low and high values by cooker ({ fire, range,
 * lumbridge, gauntlets }); a food without a Wiki chart has `stopBurn` instead. `rangeOnly` and
 * `fireOnly` limit the cooker (a `rangeRefusal` answers a range), `firemaking` is a second level needed, a `spit` roast's iron spit
 * drops when there is no room and `graphic` is its effect on the fire, and `alwaysBurns` food
 * burns at every level (with `burnBox`, a message box saying why).
 */
function cookables() {
  if (!core) return new Map();
  index();
  return cookablesByRaw;
}

/** Every recipe these two items both belong to, in data order. */
function recipesMatching(firstId, secondId) {
  index();
  if (firstId === secondId) return [];
  const seen = new Set();
  const found = [];
  for (const id of [firstId, secondId]) {
    for (const recipe of recipesByIngredient.get(id) ?? []) {
      if (seen.has(recipe)) continue;
      seen.add(recipe);
      if (recipe.ingredients.some((ingredient) => ingredient.id === firstId)
        && recipe.ingredients.some((ingredient) => ingredient.id === secondId)) found.push(recipe);
    }
  }
  return found;
}

/** The recipe these two items make, in data order (lowest level first), or null. */
function recipeWith(firstId, secondId) {
  return recipesMatching(firstId, secondId)[0] ?? null;
}

/** The item-on-item recipe that makes `productId`, or null. */
function recipeForProduct(productId) {
  index();
  return recipesByProduct.get(productId) ?? null;
}

function isRecipeIngredient(itemId) {
  index();
  return recipesByIngredient.has(itemId);
}

/** Flour, the waters it mixes with and the doughs they make ({ flourId, potId, waters, products }). */
function doughData() {
  index();
  return doughs;
}

/**
 * The sinew a meat dries into on a range ({ raw, cooked: sinew, burnt: burnt meat, level, xp, chance,
 * message, burnMessage, sinew: true, rangeOnly, members }), or undefined for any other item.
 */
function sinewFor(rawId) {
  if (!core) return undefined;
  index();
  return sinewByRaw.get(rawId);
}

/** The wines ({ grapesId, unfermentedId, wineId, badId, level, xp, chance }). */
function wineData() {
  index();
  return wines;
}

/**
 * The chance of cooking a food at `level`, from its low and high values out of 256
 * (Wiki: Module:Skilling success chart, `interp`): a straight line from `low` at level 1 to
 * `high` at 99. It keeps rising past 99, so levels up to 150 keep lowering the burn chance,
 * and a food that still burns at 99 stops at a higher level.
 */
function successChance(low, high, level) {
  const value = Math.floor((low * (99 - level)) / 98 + (high * (level - 1)) / 98 + 0.5) + 1;
  return Math.min(Math.max(value / 256, 0), 1);
}

/** The Cooking level the skill checks: the current level, raised by content ("skills:level-boost", a league relic's invisible +12). */
function level(player) {
  const request = { player, skill: core.Skill.COOKING, boost: 0 };
  api?.emitCustomEvent("skills:level-boost", request);
  return player.getSkillManager().getCurrentLevel(core.Skill.COOKING) + Math.max(0, request.boost | 0);
}

/** Whether the player has the Firemaking level a food or recipe also asks for (a row's `firemaking`). */
function hasFiremaking(player, row) {
  return !row.firemaking || player.getSkillManager().getCurrentLevel(core.Skill.FIREMAKING) >= row.firemaking;
}

/** Skewering and roasting below the Firemaking level: one chat line for both (checked in game on OSRS). */
function refuseFiremaking(player, row) {
  player.sendMessage(`You need a Firemaking level of ${row.firemaking} to use an iron spit.`);
}

/** How many items one cycle makes ("skills:actions-per-cycle", a league relic's all at once); 1 unless content says more. */
function actionsPerCycle(player, kind) {
  const request = { player, skill: core.Skill.COOKING, kind, actions: 1 };
  api?.emitCustomEvent("skills:actions-per-cycle", request);
  return Math.max(1, request.actions | 0);
}

/** Wiki: a worn Cooking cape (or max cape) never burns food, and supersedes the gauntlets. */
function wearsCookingCape(player) {
  const request = { player, skill: "COOKING", result: false };
  api?.emitCustomEvent("skillcape:has-perk", request);
  return request.result === true;
}

/** "a shark", "an anglerfish", "some shrimps", "the giant krill". */
function withArticle(name, article) {
  return `${article ?? (/^[aeiou]/i.test(name) ? "an" : "a")} ${name}`;
}

function spam(player, text) {
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, text);
}

function mesbox(player, text) {
  const { DialogueChainBuilder, StatementDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
}

function sendVarbit(player, name, value) {
  const id = core.CacheDefinitions.getVarbitId(name);
  if (Number.isInteger(id)) player.getPacketSender().sendVarbit(id, value);
}

/** Every knife a knife-on-item cut accepts (the cache's plain "Knife" objs). */
const KNIFE_NAMES = ["KNIFE", "KNIFE_2", "KNIFE_3", "KNIFE_4", "KNIFE_5"];

function knives() {
  return new Set(KNIFE_NAMES.map((name) => core.ItemIds[name]).filter(Number.isInteger));
}

function addXp(player, xp) {
  if (xp > 0) player.getSkillManager().addExperiences(core.Skill.COOKING, xp);
}

/**
 * Runs `step(tick)` every tick, as a task keyed to the player so a walk or a click cancels it.
 * Clicks are handled in the player's turn, after the cycle's tasks have run, so tick 1 is the
 * cycle after the click: something captured `n` ticks after the click happens on tick `n`.
 * `step` returns false to stop.
 */
function run(player, step) {
  let tick = 0;
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(1, player.getIndex(), false); }
    execute() {
      if (!player.isRegistered() || player.getHitpoints() <= 0 || step(++tick) === false) this.stop();
    }
    stop() {
      super.stop();
      api.emitCustomEvent("skills:production-ended", { player });
    }
  })());
}

/**
 * Does `step()` again every `ticks` (on the skill's configured tick rate) until it returns false; a walk or a click
 * stops it. `firstWait` is the wait before the first one, when it is not the usual one.
 */
function repeat(player, ticks, step, firstWait) {
  const interval = () => scheduledTicks(api, player, core.Skill.COOKING, ticks);
  let wait = firstWait ?? interval();
  run(player, () => {
    if (--wait > 0) return true;
    wait = interval();
    return step();
  });
}

module.exports = {
  init, gameval, cookables, sinewFor, recipeWith, recipesMatching, recipeForProduct, isRecipeIngredient, doughData, wineData, successChance, level, hasFiremaking, refuseFiremaking, actionsPerCycle, wearsCookingCape, withArticle,
  spam, mesbox, sendVarbit, knives, addXp, run, repeat,
  get api() { return api; },
  get core() { return core; },
};
