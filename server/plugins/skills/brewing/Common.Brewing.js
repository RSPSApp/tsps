/**
 * What the Brewing units share: the breweries, presses and brews (plugins/skills/data/brewing.json, by
 * cache gameval), the box helpers, the vat and barrel values the cache's multilocs read and each player's
 * vats, barrels and apple presses. See docs/brewing.md.
 *
 * A player's state is one persisted object, by brewery (or press-only) key: `vat` and `barrel` (the
 * varbit values), `stuff` (the stuff added), `left`, `nextAt` and `period` (an ale's growth ticks still
 * to come, the next one and the time between them), `brewMs`, `halfAt` and `doneAt` (a quest brew's own
 * timer) and `press` (0 empty, 1 crushing, 2 mush waiting for a bucket).
 */
const DATA = require("../data/brewing.json");

const STATE_ATTRIBUTE = "brewing:breweries";
/** Vat values (cache rev 243, brewing_vat_1's multiloc table). */
const VAT = Object.freeze({ EMPTY: 0, WATER: 1, MALT: 2, FIRST_BREW: 4, STRIDE: 6, BAD_ALE: 64, BAD_CIDER: 65 });
/** Barrel values (brewing_barrel_1's multiloc table): 8 a brew from 8, plus 128 when mature. */
const BARREL = Object.freeze({ EMPTY: 0, BAD_ALE: 1, BAD_CIDER: 2, UNFINISHED: 4, FIRST_BREW: 8, STRIDE: 8, MATURE: 128 });
const PINTS = 8;
const PRESS = Object.freeze({ EMPTY: 0, CRUSHING: 1, FULL: 2 });
const NUMBER_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight"];

let api = null;
let core = null;
let breweries = null;
let brews = null;
let kelda = null;
let presses = null;
const byVat = new Map();
const byBarrel = new Map();
const byValve = new Map();
const byIngredient = new Map();

function gameval(kind, name) {
  const { CacheDefinitions } = core;
  const lookup = { obj: CacheDefinitions.getObjId, loc: CacheDefinitions.getLocId, varbit: CacheDefinitions.getVarbitId,
    seq: CacheDefinitions.getSeqId, spotanim: CacheDefinitions.getSpotanimId, npc: CacheDefinitions.getNpcId }[kind];
  const id = lookup.call(CacheDefinitions, name);
  if (!Number.isInteger(id)) throw new Error(`[Brewing] unknown ${kind} gameval ${name}`);
  return id;
}
const obj = (name) => gameval("obj", name);

function bind(registry) {
  api = registry;
  core = registry.core;
}

/** Resolves the data's gamevals once the cache is loaded (the first call after startup). */
function index() {
  if (breweries) return;
  breweries = DATA.breweries.map((entry) => Object.freeze({
    ...entry,
    vatId: gameval("loc", entry.vat),
    barrelId: gameval("loc", entry.barrel),
    valveId: gameval("loc", entry.valve),
    vatVarbitId: gameval("varbit", entry.vatVarbit),
    barrelVarbitId: gameval("varbit", entry.barrelVarbit),
  }));
  brews = DATA.brews.map((entry, order) => Object.freeze({
    ...entry,
    order,
    vat: VAT.FIRST_BREW + VAT.STRIDE * order,
    barrel: BARREL.FIRST_BREW + BARREL.STRIDE * order,
    ingredientId: obj(entry.ingredient),
    glassId: obj(entry.gameval),
    matureGlassId: obj(`mature_${entry.gameval}`),
    kegIds: [1, 2, 3, 4].map((pints) => obj(`keg_${entry.gameval}_${pints}`)),
    matureKegIds: [1, 2, 3, 4].map((pints) => obj(`keg_mature_${entry.gameval}_${pints}`)),
  }));
  kelda = Object.freeze({ ...DATA.kelda, ingredientId: obj(DATA.kelda.ingredient), glassId: obj(DATA.kelda.gameval) });
  const press = (entry, empty, full, spotanim) => Object.freeze({ key: entry.key, name: entry.name, quest: entry.quest ?? null,
    tile: entry.pressTile, emptyId: gameval("loc", empty), fullId: gameval("loc", full), spotanimId: gameval("spotanim", spotanim) });
  presses = [
    ...breweries.map((brewery) => press(brewery, "farming_applebarrel_empty", "farming_applebarrel_mush", "farming_applebarrel_forcrush_spotanim")),
    ...DATA.presses.map((entry) => press(entry, entry.empty, entry.full, entry.spotanim)),
  ];
  for (const brewery of breweries) {
    byVat.set(brewery.vatId, brewery);
    byBarrel.set(brewery.barrelId, brewery);
    byValve.set(brewery.valveId, brewery);
  }
  for (const brew of brews) byIngredient.set(brew.ingredientId, brew);
}

const allBreweries = () => (index(), breweries);
const allBrews = () => (index(), brews);
/** Every apple press: the breweries' and the press-only ones, each `{ key, quest, tile, emptyId, fullId, spotanimId }`. */
const allPresses = () => (index(), presses);
const keldaBrew = () => (index(), kelda);
const breweryByVat = (id) => (index(), byVat.get(id) ?? null);
const breweryByBarrel = (id) => (index(), byBarrel.get(id) ?? null);
const breweryByValve = (id) => (index(), byValve.get(id) ?? null);
const breweryByKey = (key) => allBreweries().find((brewery) => brewery.key === key) ?? null;
const brewByIngredient = (id) => (index(), byIngredient.get(id) ?? null);

/**
 * What a vat value holds: `{ brew, phase }` with phase "ingredient", "brewing1", "brewing2", "normal" or
 * "mature" for a brew (Kelda stout's 68-71 too) or `{ bad: true }` for bad ale or cider; null for anything else.
 */
function vatContents(value) {
  index();
  if (value === VAT.BAD_ALE || value === VAT.BAD_CIDER) return { bad: true, cider: value === VAT.BAD_CIDER };
  if (value >= kelda.vat && value <= kelda.vat + 3) {
    return { brew: kelda, phase: ["ingredient", "brewing1", "brewing2", "normal"][value - kelda.vat] };
  }
  const offset = value - VAT.FIRST_BREW;
  if (offset < 0) return null;
  const brew = brews[Math.floor(offset / VAT.STRIDE)];
  const phase = ["ingredient", "brewing1", "brewing2", "normal", "mature"][offset % VAT.STRIDE];
  return brew && phase ? { brew, phase } : null;
}

/** What a barrel value holds: `{ brew, mature, pints }` or `{ drain: true }` for the drain-only contents; null when empty. */
function barrelContents(value) {
  index();
  if (value === kelda.barrel) return { brew: kelda, mature: false, pints: 1 };
  if (value === BARREL.BAD_ALE || value === BARREL.BAD_CIDER || value === BARREL.UNFINISHED) return { drain: true };
  const mature = value >= BARREL.MATURE;
  const offset = (mature ? value - BARREL.MATURE : value) - BARREL.FIRST_BREW;
  if (offset < 0) return null;
  const brew = brews[Math.floor(offset / BARREL.STRIDE)];
  return brew ? { brew, mature, pints: (offset % BARREL.STRIDE) + 1 } : null;
}

/** A brew's name in the boxes: "mature Axeman's Folly" (video), as the vat examines name it (cache). */
const brewName = (brew, mature) => (mature ? `mature ${brew.name}` : brew.name);

/** Ours: the low three bits count the pints left less one; all eight show the same loc. */
const barrelValue = (brew, mature, pints) => brew.barrel + (pints - 1) + (mature ? BARREL.MATURE : 0);

function stateOf(player) {
  const value = player.getAttribute(STATE_ATTRIBUTE);
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

/** The brewery's entry in the player's state (a fresh empty one when there is none). */
function breweryState(player, brewery) {
  const entry = stateOf(player)[brewery.key];
  return entry && typeof entry === "object" ? entry : { vat: VAT.EMPTY, barrel: BARREL.EMPTY };
}

/** Saves the brewery's entry; an empty vat, barrel and press leave nothing saved for it. */
function save(player, brewery, entry) {
  const state = { ...stateOf(player) };
  const idle = !entry.vat && !entry.barrel && !entry.press;
  if (idle) delete state[brewery.key];
  else state[brewery.key] = entry;
  player.setAttribute(STATE_ATTRIBUTE, Object.keys(state).length ? state : null);
}

/** Re-sends a multiloc so it redraws from its varbit at once. */
function refreshObject(player, id, tile) {
  const object = core.MapObjects.get(id, new core.Location(tile[0], tile[1], tile[2]), player.getPrivateArea?.() ?? null);
  if (!object) return;
  const sender = player.getPacketSender();
  sender.sendObjectRemoval(object);
  sender.sendObject(object);
}

function setVat(player, brewery, entry, value) {
  entry.vat = value;
  save(player, brewery, entry);
  player.getPacketSender().sendVarbit(brewery.vatVarbitId, value);
  refreshObject(player, brewery.vatId, brewery.vatTile);
}

function setBarrel(player, brewery, entry, value) {
  entry.barrel = value;
  save(player, brewery, entry);
  player.getPacketSender().sendVarbit(brewery.barrelVarbitId, value);
  refreshObject(player, brewery.barrelId, brewery.barrelTile);
}

/** Sends every brewery's vat and barrel varbits (login, bootstrap). */
function sync(player) {
  const sender = player.getPacketSender();
  for (const brewery of allBreweries()) {
    const entry = breweryState(player, brewery);
    sender.sendVarbit(brewery.vatVarbitId, entry.vat | 0);
    sender.sendVarbit(brewery.barrelVarbitId, entry.barrel | 0);
  }
}

function start(player, ...dialogues) {
  const chain = new core.DialogueChainBuilder();
  dialogues.forEach((dialogue) => chain.add(dialogue));
  player.getDialogueManager().startDialogues(chain);
}

/** An item box (OBJECTBOX), as the brewery shows its ingredients and filled glasses. */
const itemBox = (player, itemId, text) => start(player, new core.ItemStatementDialogue(0, itemId, text));
/** A plain message box, as the valve, Check and the refusals show. */
const messageBox = (player, text) => start(player, new core.StatementDialogue(0, text));

function questComplete(player, key) {
  const request = { player, key, complete: false };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

/** Ours: a brewery a quest unlocks answers a use before it with the game's own reply to a use that does nothing. */
function locked(player, brewery) {
  if (!brewery.quest || questComplete(player, brewery.quest)) return false;
  player.sendMessage("Nothing interesting happens.");
  return true;
}

/** Plays the cache's seq `name` on the player (docs/brewing.md names each action's). */
const animate = (player, name) => player.performAnimation(new core.Animation(gameval("seq", name)));

const cookingLevel = (player) => player.getSkillManager().getCurrentLevel(core.Skill.COOKING);

module.exports = {
  STATE_ATTRIBUTE, VAT, BARREL, PINTS, PRESS, NUMBER_WORDS,
  bind, gameval, obj,
  get api() { return api; },
  get core() { return core; },
  allBreweries, allBrews, allPresses, keldaBrew, breweryByVat, breweryByBarrel, breweryByValve, breweryByKey, brewByIngredient,
  vatContents, barrelContents, barrelValue, brewName,
  stateOf, breweryState, save, refreshObject, setVat, setBarrel, sync,
  itemBox, messageBox, questComplete, locked, animate, cookingLevel,
};
