"use strict";

/**
 * Managing Miscellania (https://oldschool.runescape.wiki/w/Managing_Miscellania): the kingdom's
 * state and the daily economy, shared by the units beside this file.
 *
 * The state is one persisted attribute: coffers, the workers on each job, the fish, hardwood
 * and herb/flax choices, the resource points saved up, the last day paid and the last day the
 * player was on Miscellania or Etceteria. Approval (favour, 0-127) stays with Throne of
 * Miscellania, which owns varbit misc_approval; it is read and set through that quest's
 * miscellania:get-approval / miscellania:set-approval events.
 *
 * Days are whole UTC days (OSRS pays at midnight UTC), worked out from the last day paid, so
 * days spent offline are paid exactly as if the server had run through them. Content may make the
 * subjects work by the hour instead ("miscellania:rules" `periodMs`), kept the same way from the
 * last hour paid. Every formula is
 * the Wiki calculator's (Module:Miscellania_calculator); see ./data/kingdom.json.
 */

const Display = require("./Display.ManagingMiscellania");
const DATA = require("./data/kingdom.json");

const KINGDOM_ATTRIBUTE = "managing-miscellania:kingdom";
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/** Jobs as the interface lays them out (varbits misc_points_*). */
const JOBS = Display.JOBS;
/** misc_rarewood_type: 0 mahogany, 1 teak, 2 both. */
const HARDWOOD = { MAHOGANY: 0, TEAK: 1, BOTH: 2 };

/** Miscellania and Etceteria, both islands (a visit keeps the subjects working). */
const ISLANDS = { minX: 2496, maxX: 2623, minY: 3776, maxY: 3903 };

const state = { api: null, core: null, items: null, varbits: null };

function bind(api) {
  state.api = api;
  state.core = api.core;
  if (!state.items) resolveIds(api.core.CacheDefinitions);
}

/** Every item and varbit from its cache gameval name. */
function resolveIds(cache) {
  const item = (name) => {
    const id = cache.getObjId(name.toLowerCase());
    if (id === null || id === undefined) throw new Error(`[ManagingMiscellania] unknown item ${name}`);
    return id;
  };
  const items = {};
  for (const name of ["MAPLE_LOGS", "COAL", "RAW_TUNA", "RAW_SWORDFISH", "TUNA", "SWORDFISH", "FLAX",
    "MAHOGANY_LOGS", "TEAK_LOGS", "LOGS", "COINS", "TRAIL_CLUE_EASY_SIMPLE001", "RAW_LOBSTER",
    "RAKE", "WEEDS", "BUCKET_COMPOST", "BUCKET_SUPERCOMPOST", "BUCKET_EMPTY"]) items[name] = item(name);
  const tables = {};
  for (const [key, rows] of Object.entries(DATA.tables)) {
    tables[key] = rows.map(([name, weight, max]) => ({
      itemId: name === "CLUE_EASY" ? -1 : item(name),
      clue: name === "CLUE_EASY",
      weight,
      max,
    }));
  }
  const varbit = (name) => {
    const id = cache.getVarbitId(name);
    if (!Number.isInteger(id)) throw new Error(`[ManagingMiscellania] unknown varbit ${name}`);
    return id;
  };
  const coinsLost = cache.getVarpId("tracking_coins_lost");
  if (!Number.isInteger(coinsLost)) throw new Error("[ManagingMiscellania] unknown varp tracking_coins_lost");
  state.items = { ...items, tables };
  state.varbits = {
    coinsLost,
    approval: varbit("misc_approval"),
    coffers: varbit("misc_coffers"),
    workers: {
      wood: varbit("misc_points_wood"),
      herbs: varbit("misc_points_herb"),
      fish: varbit("misc_points_fish"),
      mine: varbit("misc_points_mine"),
      hardwood: varbit("misc_points_rarewood"),
      farm: varbit("misc_points_farm"),
    },
    hardwoodType: varbit("misc_rarewood_type"),
    herbsOrFlax: varbit("misc_herbs_or_flax"),
    cooked: varbit("misc_cooked"),
    resourceTotal: varbit("misc_restotal_lowbits"),
  };
}

const getCore = () => state.core;
const getApi = () => state.api;
const items = () => state.items;
const varbits = () => state.varbits;

// --- Quests

function questComplete(player, key) {
  const request = { player, key, complete: null };
  getApi().emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

/**
 * The kingdom's rules for this player: whether they rule it and with Royal Trouble's enhancements
 * (the quests), what the workers' pay costs, how much they gather, an approval held fixed, and
 * whether managing it counts as a visit wherever the player is (`visiting`).
 * Content may change them ("miscellania:rules", a league relic's pocket kingdom).
 */
function rules(player) {
  const request = {
    player, ruler: questComplete(player, "throne_of_miscellania"), royalTrouble: questComplete(player, "royal_trouble"),
    payMultiplier: 1, outputMultiplier: 1, approval: null, visiting: false, periodMs: DAY_MS,
  };
  getApi().emitCustomEvent("miscellania:rules", request);
  return request;
}

const ruler = (player) => rules(player).ruler === true;
const royalTrouble = (player) => rules(player).royalTrouble === true;

function favour(player) {
  const request = { player, value: null };
  getApi().emitCustomEvent("miscellania:get-approval", request);
  return Number.isFinite(request.value) ? request.value : 0;
}

function setFavour(player, value) {
  getApi().emitCustomEvent("miscellania:set-approval", { player, value });
}

/** The percentage Advisor Ghrim and the quest show for a favour value. */
function approvalPercent(value) {
  return Math.floor((value * 100) / DATA.favourMax);
}

// --- State

function today(nowMs = Date.now()) {
  return Math.floor(nowMs / DAY_MS);
}

/** Existing regents and Pocket Kingdom start idle when first accessed without a saved kingdom. */
function freshKingdom(day) {
  return {
    coffer: 10000,
    workers: { mine: 0, herbs: 0, wood: 0, fish: 0, hardwood: 0, farm: 0 },
    cooked: false,
    hardwoodType: HARDWOOD.MAHOGANY,
    flax: false,
    points: 0,
    lastDay: day,
    lastVisitDay: day,
  };
}

function kingdomOf(player, day = today()) {
  const saved = player.getAttribute(KINGDOM_ATTRIBUTE);
  if (saved && typeof saved === "object" && Number.isFinite(saved.coffer)) return saved;
  const fresh = freshKingdom(day);
  player.setAttribute(KINGDOM_ATTRIBUTE, fresh);
  return fresh;
}

function save(player, kingdom) {
  player.setAttribute(KINGDOM_ATTRIBUTE, { ...kingdom, workers: { ...kingdom.workers } });
}

function limits(rt) {
  const key = rt ? "royalTrouble" : "base";
  return {
    cofferMax: DATA.cofferMax[key],
    dailyPayMax: DATA.dailyPayMax[key],
    favourSubtraction: DATA.favourSubtraction[key],
    workers: DATA.workers[key],
  };
}

function workersBusy(kingdom) {
  return JOBS.reduce((sum, job) => sum + (kingdom.workers?.[job] | 0), 0);
}

// --- The day's work (pure)

/**
 * The favour after one more day. Above 32 (25%) it falls towards it; below, where thefts and kills can take it, it climbs
 * back. The steps are live's: in rsprox 948 (rev 235, world 367, tick 9690, after Royal Trouble) a bottle of the endless
 * night takes 32 to 8, and the same tick has 12, 17, 23, 30 and 32, read here as days owed. Ours: the formula through
 * those five steps, so also every step from another value (none is recorded below 8), and the climb before Royal Trouble.
 */
function nextDaysFavour(favourNow, subtraction) {
  if (favourNow < DATA.favourFloor) return Math.min(DATA.favourFloor, favourNow + Math.ceil((favourNow + 12) / 5));
  return Math.max(DATA.favourFloor, favourNow - Math.ceil((subtraction - favourNow) / 15));
}

/**
 * Pays every day since the last one, up to 30 days after the last visit; or, with `rates.hour`
 * (the current hour, for subjects paid by the hour), every hour since the last, each a full pay
 * and a full day's work. Returns the new kingdom and favour, and the balances and favour after each ordinary day.
 * Hourly work has no recorded sequence. Send its final balances together, without a packet per hour.
 *
 * The days still owed when the pay turns hourly are paid first, as ordinary days (ours: at the ordinary price and the
 * approval as it stood).
 *
 * `rates.payMultiplier` is the share of the coins a day's work costs: the coffers give up at most
 * that share of the daily maximum, still a tenth of what they hold, and it buys that much more work.
 */
function payDays(kingdom, favourNow, day, rt, rates = {}) {
  const hourly = Number.isInteger(rates.hour);
  let steps = [];
  if (hourly && !Number.isInteger(kingdom.lastHour)) ({ kingdom, favour: favourNow, steps } = payDays(kingdom, favourNow, day, rt));
  const next = { ...kingdom, workers: { ...kingdom.workers } };
  const cap = limits(rt);
  // The workers' pay, scaled ("miscellania:rules"): the same work for a share of the coins.
  const payMultiplier = rates.payMultiplier > 0 ? rates.payMultiplier : 1;
  const fixedFavour = Number.isFinite(rates.approval);
  let currentFavour = fixedFavour ? rates.approval : favourNow;
  const lastWorkday = Math.min(day, next.lastVisitDay + DATA.pauseAfterDays);
  // As with days, hours are paid up to the end of the last day the visits keep the subjects working
  // (`lastWorkday`). The first hourly pay has no hours behind it.
  const lastPayHour = lastWorkday === day ? rates.hour : (lastWorkday + 1) * 24;
  const owed = hourly ? Math.max(0, lastPayHour - (next.lastHour ?? rates.hour)) : lastWorkday - next.lastDay;
  for (let shift = 0; shift < owed; shift++) {
    const coins = Math.min(5 + Math.floor(next.coffer / 10), Math.ceil(cap.dailyPayMax * payMultiplier), next.coffer);
    const paid = Math.min(cap.dailyPayMax, Math.floor(coins / payMultiplier));
    next.coffer -= coins;
    const effectiveness = Math.floor((paid * 100) / 8333);
    next.points = Math.min(DATA.resourcePointCap, next.points + Math.floor((effectiveness * currentFavour) / 100));
    if (!fixedFavour) currentFavour = nextDaysFavour(currentFavour, cap.favourSubtraction);
    if (!hourly) steps.push({ coffer: next.coffer, points: next.points, favour: currentFavour });
  }
  next.lastDay = Math.max(next.lastDay, day);
  if (hourly) next.lastHour = Math.max(next.lastHour ?? rates.hour, rates.hour);
  else delete next.lastHour; // days paid by the day leave no hours to pay
  return { kingdom: next, favour: currentFavour, steps };
}

/** floor(workers * inverseCost * points / 2048). */
function baseQuantity(workers, inverseCost, points) {
  return Math.floor((workers * inverseCost * points) / 2048);
}

/** n rolls on a weighted table, each row capped at its maximum. Returns [itemId|clue, count]. */
function rollTable(table, rolls, random = Math.random) {
  const counts = new Map();
  if (rolls <= 0) return counts;
  const total = table.reduce((sum, row) => sum + row.weight, 0);
  for (let i = 0; i < rolls; i++) {
    let at = random() * total;
    let row = table[table.length - 1];
    for (const r of table) {
      if ((at -= r.weight) < 0) {
        row = r;
        break;
      }
    }
    const key = row.clue ? "clue" : row.itemId;
    const have = counts.get(key) ?? 0;
    if (row.max !== undefined && have >= row.max) continue;
    counts.set(key, have + 1);
  }
  return counts;
}

function add(out, key, count) {
  if (count > 0) out.set(key, (out.get(key) ?? 0) + count);
}

function addAll(out, counts) {
  for (const [key, count] of counts) add(out, key, count);
}

/** Everything the subjects gathered with these points, by the module's rules. Keys: item ids, or "clue". */
function gather(kingdom, random = Math.random, outputMultiplier = 1) {
  const out = new Map();
  const i = items();
  const t = i.tables;
  const cost = DATA.inverseCost;
  const w = kingdom.workers ?? {};
  const points = kingdom.points;

  const maple = baseQuantity(w.wood, cost.maple, points);
  add(out, i.MAPLE_LOGS, maple);
  addAll(out, rollTable(t.nests, Math.min(999, Math.floor(maple / 100)), random));

  const coal = baseQuantity(w.mine, cost.coal, points);
  add(out, i.COAL, coal);
  addAll(out, rollTable(t.miningGems, Math.floor(coal / 200 + 0.5), random));

  const fish = baseQuantity(w.fish, cost.fish, points);
  add(out, kingdom.cooked ? i.TUNA : i.RAW_TUNA, Math.floor(0.5 * fish));
  add(out, kingdom.cooked ? i.SWORDFISH : i.RAW_SWORDFISH, Math.floor(0.15 * fish));
  addAll(out, rollTable(t.fishingLoot, Math.floor(fish / 200), random));

  if (kingdom.flax) {
    const flax = baseQuantity(w.herbs, cost.flax, points);
    add(out, i.FLAX, flax);
    addAll(out, rollTable(t.flaxSeeds, Math.floor(flax / 600), random));
  } else {
    const herbs = baseQuantity(w.herbs, cost.herbs, points);
    addAll(out, rollTable(t.herbs, herbs, random));
    addAll(out, rollTable(t.herbSeeds, Math.floor(herbs / 100), random));
  }

  const hardwoodCost = kingdom.hardwoodType === HARDWOOD.TEAK ? cost.teak
    : kingdom.hardwoodType === HARDWOOD.BOTH ? cost.bothHardwood : cost.mahogany;
  const hardwood = baseQuantity(w.hardwood, hardwoodCost, points);
  if (kingdom.hardwoodType === HARDWOOD.BOTH) {
    add(out, i.MAHOGANY_LOGS, Math.floor(0.5 * hardwood));
    add(out, i.TEAK_LOGS, Math.floor(0.5 * hardwood));
  } else {
    add(out, kingdom.hardwoodType === HARDWOOD.TEAK ? i.TEAK_LOGS : i.MAHOGANY_LOGS, hardwood);
  }
  addAll(out, rollTable(t.nests, Math.floor(hardwood / 350), random));

  const farm = baseQuantity(w.farm, cost.farm, points);
  addAll(out, rollTable(t.seeds, farm, random));
  addAll(out, rollTable(t.treeSeeds, Math.floor(farm / 200), random));
  // More of every resource ("miscellania:rules"), each count scaled and rounded down; the clues stay as rolled.
  if (outputMultiplier > 0 && outputMultiplier !== 1) {
    for (const [key, count] of out) if (key !== "clue") out.set(key, Math.floor(count * outputMultiplier));
  }
  return out;
}

// --- Visits

function onIslands(player) {
  const at = player.getLocation();
  return at.getX() >= ISLANDS.minX && at.getX() <= ISLANDS.maxX && at.getY() >= ISLANDS.minY && at.getY() <= ISLANDS.maxY;
}

/** Whether the player is at the kingdom: on its islands, or managing it from anywhere (the rules' `visiting`). */
function visiting(player, rule = rules(player)) {
  return onIslands(player) || rule.visiting === true;
}

/**
 * Brings the kingdom up to today: pays the days owed (favour moves towards 25% with them) and, when the
 * player is on the islands, records the visit. Only for regents.
 */
function catchUp(player, day = today(), nowMs = Date.now()) {
  const rule = rules(player);
  if (rule.ruler !== true) return null;
  const approval = Number.isFinite(rule.approval) ? Math.max(0, Math.min(DATA.favourMax, Math.floor(rule.approval))) : null;
  const before = kingdomOf(player, day);
  const result = payDays(before, favour(player), day, rule.royalTrouble === true,
    { payMultiplier: rule.payMultiplier, approval, hour: rule.periodMs === HOUR_MS ? Math.floor(nowMs / HOUR_MS) : null });
  if (visiting(player, rule)) result.kingdom.lastVisitDay = day;
  save(player, result.kingdom);
  // Commit first. Listeners notified by setFavour can read the kingdom again.
  Display.settle(player, varbits(), before, result, (value) => {
    if (value !== favour(player)) setFavour(player, value);
  });
  return result.kingdom;
}

module.exports = {
  DATA,
  KINGDOM_ATTRIBUTE,
  DAY_MS,
  HOUR_MS,
  JOBS,
  HARDWOOD,
  ISLANDS,
  state,
  bind,
  getCore,
  getApi,
  items,
  varbits,
  ruler,
  rules,
  royalTrouble,
  favour,
  setFavour,
  approvalPercent,
  today,
  freshKingdom,
  kingdomOf,
  save,
  limits,
  workersBusy,
  payDays,
  baseQuantity,
  rollTable,
  gather,
  onIslands,
  visiting,
  catchUp,
};
