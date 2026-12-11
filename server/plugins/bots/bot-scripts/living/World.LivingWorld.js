"use strict";

// The Living World on paper: every profile not in the game keeps playing. A step (each game tick,
// a few milliseconds) gives a handful of profiles their turn; a turn plays the minutes since the
// last one (at most 30), job after job:
//
//   work      a skilling or combat method (data/world-methods.json): XP and products by the minute,
//             its inputs used up, its tools and supplies bought from its coins (an ironman gathers
//             or makes its own), what it has no use for sold when the job ends;
//   quest     the next quest of the guide's order whose requirements it meets;
//   boss      a boss trip (data/bosses.json) its levels, combat and quests allow;
//   slayer    a Slayer task;
//   minigame  a minigame or activity (data/minigames.json) it can enter;
//   pk        a PK trip (PKers): fights, kills and deaths on paper;
//   idle      between jobs, at a bank.
//
// It picks, in order: a PK trip, a quest, a boss trip or Slayer task, a minigame, else skilling,
// each by its personality's chance and what it can do; skilling is weighed by its personality, its
// build and its lowest levels, and a profile short of coins works its best earner.

const D = require("./Data.LivingWorld");
const Roster = require("./Roster.LivingWorld");

const MINUTE_MS = 60_000;
const TICKS_PER_MINUTE = 100;
const GAP_MS = 30 * MINUTE_MS;
const MIN_STEP_MS = MINUTE_MS;
const STEP_BUDGET_MS = 4;
const STEP_MAX_PROFILES = 25;
const JOB_MINUTES = [10, 30];
const QUEST_MINUTES = [15, 35];
const EFFICIENCY = 0.85;
const SUPPLY_RESERVE = 20_000;
const POOR_COINS = 50_000;
const SUPPLY_MINUTES = 30;
const FEED_KEPT = 80;
const PROFILE_FEED_KEPT = 12;
const STARTER_TOOLS = ["BRONZE_AXE", "BRONZE_PICKAXE", "SMALL_FISHING_NET", "TINDERBOX"];
const HUNTER_KEEPS = new Set(["CHINCHOMPA", "RED_CHINCHOMPA", "BLACK_CHINCHOMPA"]);

// ---------------------------------------------------------------------------------------------
// Methods
// ---------------------------------------------------------------------------------------------

let methodsCache = null;

/** The background methods, resolved to item ids; one naming an item this server lacks is left out. */
function methods() {
  if (methodsCache) return methodsCache;
  const raw = D.file("world-methods.json").methods ?? {};
  const out = [];
  for (const [key, def] of Object.entries(raw)) {
    if (!D.SKILLS.includes(def.skill)) continue;
    const ids = (record = {}) => {
      const list = [];
      for (const [name, amount] of Object.entries(record)) {
        const id = D.itemId(name);
        if (id === null) return null;
        list.push([id, Number(amount) || 1]);
      }
      return list;
    };
    const inputs = ids(def.inputs);
    const loot = ids(def.loot);
    const tools = [...(def.tools ?? []), ...(def.tool ? [def.tool] : [])].map(D.itemId);
    const output = def.output ? D.itemId(def.output) : null;
    if (!inputs || !loot || tools.includes(null) || (def.output && output === null)) continue;
    const fight = !!def.npc && !def.spell;
    out.push({
      key, skill: def.skill, level: Number(def.level ?? 1), requires: def.requires ?? {}, xp: Number(def.xp),
      ticks: Math.max(1, Number(def.ticks)), activity: def.activity ?? D.pretty(key), inputs, loot,
      tools: fight ? [] : tools, output, outputKey: def.output ?? null, makes: Math.max(1, Number(def.makes ?? 1)),
      hpXp: Number(def.hitpointsXp ?? 0), fight, quest: def.quest ?? null, minCombat: Number(def.minCombat ?? 0),
      members: !D.F2P_SKILLS.has(def.skill), poorOnly: def.poor === true, maxLevel: Number(def.maxLevel) || 0,
      npc: typeof def.npc === "string" ? def.npc : null,
    });
  }
  methodsCache = out;
  return out;
}

const methodByKey = (key) => methods().find((method) => method.key === key) ?? null;

// ---------------------------------------------------------------------------------------------
// The profile's account
// ---------------------------------------------------------------------------------------------

const level = (profile, skill) => D.levelOf(profile.xp, skill);
const coinsOf = (profile) => Number(profile.items[D.COINS()]) || 0;
const iron = (profile) => profile.mode === "ironman";
const members = (profile, world) => D.totalOf(profile.xp) >= world.settings.membersTotalLevel;

function addItem(profile, id, amount) {
  if (!amount || id === null) return;
  const left = Math.max(0, (Number(profile.items[id]) || 0) + amount);
  if (left > 0) profile.items[id] = left;
  else delete profile.items[id];
}

function addXp(profile, skill, amount, world) {
  if (!(amount > 0) || !D.SKILLS.includes(skill)) return 0;
  const before = Number(profile.xp[skill]) || 0;
  // A capped skill (a pure's Defence) stays just under its cap's next level.
  const cap = Roster.capOf(profile, skill);
  const ceiling = cap >= 99 ? D.XP_CAP : D.xpFor(cap + 1) - 1;
  const after = Math.min(ceiling, before + amount);
  if (after <= before) return 0;
  const levelBefore = D.levelFor(before);
  profile.xp[skill] = Math.floor(after);
  const levelAfter = D.levelFor(after);
  if (levelAfter > levelBefore && levelAfter >= 50) {
    world?.note(profile, levelAfter === 99 ? `reached 99 ${D.pretty(skill)}!` : `reached level ${levelAfter} ${D.pretty(skill)}`, levelAfter === 99);
  }
  return after - before;
}

// ---------------------------------------------------------------------------------------------
// Choosing a job
// ---------------------------------------------------------------------------------------------

function weightFor(profile, skill, at) {
  const persona = Roster.PERSONAS[profile.persona] ?? Roster.PERSONAS.casual;
  const group = D.MELEE.includes(skill) || skill === "hitpoints" ? "melee" : skill;
  let weight = Number(persona.weights[group] ?? 1) || 1;
  const interest = Roster.builds()[profile.build]?.interests?.[skill];
  if (interest) weight *= interest;
  // Towards its next quest's requirements.
  if (profile.questGoal?.[skill] > at) weight *= profile.persona === "tryhard" ? 10 : 5;
  // Lower skills are wanted more.
  weight *= 0.3 + (99 - at) / 50;
  return Math.max(0.05, weight);
}

const worth = (method) => (method.output !== null ? D.priceOf(method.output) * method.makes : 0) + method.loot.reduce((sum, [id, amount]) => sum + D.priceOf(id) * amount, 0);
const cost = (method) => method.inputs.reduce((sum, [id, amount]) => sum + D.priceOf(id) * amount, 0);
const toolPrice = (id) => Math.max(50, D.priceOf(id));

/** The skilling and combat methods it can work, by skill, its best three each, weighed. */
function workChoices(profile, world) {
  const isMember = members(profile, world);
  const combat = D.combatOf(profile.xp);
  const starter = new Set(STARTER_TOOLS.map(D.itemId));
  const owned = (id) => (Number(profile.items[id]) || 0) > 0 || starter.has(id);
  const peaceful = Roster.peaceful(profile);
  const budget = coinsOf(profile) - SUPPLY_RESERVE;
  const poor = !iron(profile) && coinsOf(profile) < POOR_COINS;
  const bySkill = new Map();
  const wanted = new Set();
  const supply = new Map();
  const meleeOpen = D.MELEE.filter((skill) => level(profile, skill) < Roster.capOf(profile, skill));
  for (const method of methods()) {
    if (method.members && !isMember) continue;
    if (method.fight && (peaceful || (!meleeOpen.length && level(profile, "ranged") >= Roster.capOf(profile, "ranged")))) continue;
    if (!method.fight && level(profile, method.skill) >= Roster.capOf(profile, method.skill)) continue;
    if (method.quest && !profile.quests.includes(method.quest)) continue;
    const trains = method.fight ? Math.max(level(profile, "attack"), level(profile, "ranged")) : level(profile, method.skill);
    if (trains < method.level) continue;
    if (method.minCombat && combat < method.minCombat) continue;
    if (method.poorOnly && (!poor || (method.maxLevel > 0 && level(profile, method.skill) > method.maxLevel))) continue;
    if (Object.entries(method.requires).some(([skill, need]) => D.SKILLS.includes(skill) && level(profile, skill) < need)) continue;
    const lackTools = method.tools.filter((id) => !owned(id));
    if (lackTools.length && lackTools.reduce((sum, id) => sum + toolPrice(id), 0) > budget) continue;
    let buyInputs = false;
    const profit = (worth(method) - cost(method)) / method.ticks;
    if (method.inputs.length) {
      const actions = Math.min(...method.inputs.map(([id, amount]) => Math.floor((Number(profile.items[id]) || 0) / amount)));
      if (actions < 14) {
        if (iron(profile)) {
          // An ironman gathers or makes its own: what it is short of is made first.
          for (const [id, amount] of method.inputs) if ((Number(profile.items[id]) || 0) < amount * 14) wanted.add(id);
          continue;
        }
        if (cost(method) * 14 > budget || (poor && profit <= 0 && !method.poorOnly)) continue;
        buyInputs = true;
      }
    }
    if (lackTools.length || buyInputs) supply.set(method, { tools: lackTools, inputs: buyInputs });
    const key = method.fight ? "combat" : method.skill;
    const list = bySkill.get(key) ?? [];
    list.push([method, method.xp / method.ticks, profit]);
    bySkill.set(key, list);
  }
  let bestProfit = 0;
  for (const list of bySkill.values()) for (const [, , profit] of list) bestProfit = Math.max(bestProfit, profit);
  const choices = [];
  for (const [key, list] of bySkill) {
    const makesWanted = (method) => wanted.size > 0 && method.output !== null && wanted.has(method.output);
    list.sort((a, b) => (poor ? Number(b[0].poorOnly) - Number(a[0].poorOnly) || b[2] - a[2] : 0)
      || Number(makesWanted(b[0])) - Number(makesWanted(a[0])) || b[1] - a[1]);
    const lead = key === "combat" ? Math.min(...D.MELEE.map((skill) => level(profile, skill))) : level(profile, key);
    let weight = weightFor(profile, key === "combat" ? "attack" : key, lead);
    if (poor && bestProfit > 0 && list[0][2] >= bestProfit * 0.6) weight *= 3;
    if (list.some(([method]) => makesWanted(method))) weight *= 2.5;
    choices.push({ key, methods: list.slice(0, 3).map(([method]) => method), weight, poor, wanted, supply });
  }
  return choices;
}

/** Buys the tools and half an hour of inputs a method needs; false when it cannot afford them. */
function buySupplies(profile, method, lacking) {
  let budget = coinsOf(profile) - SUPPLY_RESERVE;
  for (const id of lacking.tools ?? []) {
    const price = toolPrice(id);
    if (budget < price) return false;
    addItem(profile, D.COINS(), -price);
    addItem(profile, id, 1);
    budget -= price;
  }
  if (lacking.inputs) {
    const per = Math.max(1, cost(method));
    const bought = Math.min(Math.ceil(SUPPLY_MINUTES * TICKS_PER_MINUTE / method.ticks), Math.floor(budget / per));
    if (bought < 14) return false;
    for (const [id, amount] of method.inputs) addItem(profile, id, amount * bought);
    addItem(profile, D.COINS(), -Math.ceil(per * bought));
  }
  return true;
}

/** The melee skill (lowest first) or Ranged a fight trains, as its build allows. */
function fightSkill(profile) {
  const open = D.MELEE.filter((skill) => level(profile, skill) < Roster.capOf(profile, skill));
  const interests = Roster.builds()[profile.build]?.interests ?? {};
  const rangedOpen = level(profile, "ranged") < Roster.capOf(profile, "ranged");
  if (rangedOpen && (!open.length || Math.random() < ((interests.ranged ?? 0) > 1 ? 0.75 : 0.15))) return "ranged";
  if (!open.length) return null;
  return open.reduce((low, next) => ((Number(profile.xp[next]) || 0) < (Number(profile.xp[low]) || 0) ? next : low));
}

// --- quests ---

const squash = (text) => String(text).toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const REQ_SKILL = (name) => {
  const key = squash(name);
  if (key === "quest_points") return "qp";
  if (key === "combat" || key === "combat_level") return "combat";
  return D.SKILLS.includes(key) ? key : null;
};

/** The next quest in the guide's order it has not done: { entry, key, missing: [[skill, level]] }. */
function nextQuest(profile) {
  for (const entry of D.file("quest-guide.json").quests) {
    const key = squash(entry.name);
    if (profile.quests.includes(key)) continue;
    const missing = [];
    for (const req of entry.reqs ?? []) {
      const skill = REQ_SKILL(req.skill);
      if (!skill) continue;
      const have = skill === "qp" ? profile.qp : skill === "combat" ? D.combatOf(profile.xp) : level(profile, skill);
      if (have < req.level) {
        // One its build can never meet: skipped.
        if (D.SKILLS.includes(skill) && Roster.capOf(profile, skill) < req.level) { missing.length = 0; missing.push(["never", 0]); break; }
        missing.push([skill, req.level]);
      }
    }
    if (missing[0]?.[0] === "never") continue;
    return { entry, key, missing };
  }
  return null;
}

// --- bosses, Slayer, minigames ---

function meets(profile, levels = {}, combatNeed = 0, quests = []) {
  if (combatNeed && D.combatOf(profile.xp) < combatNeed) return false;
  if (Object.entries(levels).some(([skill, need]) => D.SKILLS.includes(skill) && level(profile, skill) < need)) return false;
  return quests.every((quest) => profile.quests.includes(quest));
}

function bossChoices(profile) {
  return D.file("bosses.json").bosses.filter((boss) => !boss.team && !boss.needsKc && !boss.needsItem &&
    meets(profile, boss.levels, boss.combat, boss.quests ?? []) && (!boss.slayer || level(profile, "slayer") >= boss.slayer) &&
    coinsOf(profile) >= (boss.supplies ?? 0));
}

function minigameChoices(profile) {
  const games = D.file("minigames.json");
  const out = [];
  for (const [key, game] of Object.entries(games)) {
    if (!game || typeof game !== "object" || Array.isArray(game) || !game.name || !game.gamesPerHour) continue;
    if (!meets(profile, game.levels ?? {}, game.combat ?? 0)) continue;
    out.push({ key, game });
  }
  return out;
}

const BEFORE_PK = 40;

/** Picks its next job (see the file's head for the order). */
function pickJob(profile, nowMs, world, focus = "any") {
  const persona = Roster.PERSONAS[profile.persona] ?? Roster.PERSONAS.casual;
  // `focus` narrows what it does: "any" is the persona's own mix; a kind makes that kind of job
  // certain when the account can do it (the rest of the time it is the persona's skilling).
  const gate = (kind, chance) => (focus === "any" ? Math.random() < chance : focus === kind);
  const next = nextQuest(profile);
  profile.questGoal = next?.missing?.length ? Object.fromEntries(next.missing.filter(([skill]) => D.SKILLS.includes(skill))) : null;
  const combat = D.combatOf(profile.xp);
  const job = (fields) => ({ startedAt: nowMs, xp: 0, ...fields });

  if (focus === "banking") return { startedAt: nowMs, xp: 0, kind: "idle", key: "bank", label: "Standing at a bank", left: D.between([10, 30]) };
  if (!Roster.peaceful(profile) && combat >= BEFORE_PK && gate("pking", persona.pk)) {
    return job({ kind: "pk", key: "edgeville", label: "PKing at the Edgeville ditch", left: D.between([10, 30]), kills: 0, deaths: 0 });
  }
  if (next && !next.missing.length && gate("questing", persona.quest)) {
    return job({ kind: "quest", key: next.key, label: `Questing: ${next.entry.name}`, left: D.between(members(profile, world) ? [20, 60] : QUEST_MINUTES) });
  }
  const fights = focus === "any" ? Math.random() < persona.boss : focus === "slayer" || focus === "bossing";
  if (!Roster.peaceful(profile) && members(profile, world) && fights) {
    const slayer = D.file("bosses.json").slayer;
    if ((focus === "any" ? Math.random() < 0.5 : focus === "slayer") && combat >= 30) {
      return job({ kind: "slayer", key: "task", label: "On a Slayer task", left: D.between(slayer.taskMinutes ?? [35, 70]), kills: 0 });
    }
    const bosses = bossChoices(profile);
    if (bosses.length) {
      const boss = D.pick(bosses);
      return job({ kind: "boss", key: boss.key, label: `Killing ${boss.name}`, left: D.between([20, 40]), kills: 0, died: false });
    }
  }
  if (gate("minigames", persona.minigame)) {
    const games = minigameChoices(profile).filter(({ game }) => members(profile, world) || game.f2p === true);
    if (games.length) {
      const { key, game } = D.pick(games);
      return job({ kind: "minigame", key, label: `Playing ${game.name}`, left: D.between(D.file("minigames.json").minutes ?? [25, 50]), games: 0 });
    }
  }
  const choices = workChoices(profile, world);
  if (!choices.length) return job({ kind: "idle", key: "bank", label: "Standing at a bank", left: 10 });
  const choice = D.weighted(choices, (entry) => entry.weight);
  const first = choice.methods[0];
  const directed = choice.poor || (choice.wanted.size > 0 && first.output !== null && choice.wanted.has(first.output));
  const method = directed ? first : D.pick(choice.methods);
  const lacking = choice.supply.get(method);
  if (lacking && !buySupplies(profile, method, lacking)) return job({ kind: "idle", key: "bank", label: "Between jobs", left: 5 });
  const trains = method.fight ? fightSkill(profile) : method.skill;
  if (!trains) return job({ kind: "idle", key: "bank", label: "Between jobs", left: 5 });
  return job({ kind: "work", key: method.key, trains, label: method.activity, left: D.between(JOB_MINUTES) });
}

// ---------------------------------------------------------------------------------------------
// Playing the time
// ---------------------------------------------------------------------------------------------

function playWork(profile, doing, minutes, world) {
  const method = methodByKey(doing.key);
  if (!method) return (doing.left = 0);
  const at = level(profile, doing.trains);
  const speed = EFFICIENCY * (1 + Math.min(0.4, Math.max(0, at - method.level) / 50));
  let actions = Math.floor(minutes * TICKS_PER_MINUTE / method.ticks * speed + Math.random());
  for (const [id, amount] of method.inputs) actions = Math.min(actions, Math.floor((Number(profile.items[id]) || 0) / amount));
  if (actions <= 0) return (doing.left = 0);
  for (const [id, amount] of method.inputs) addItem(profile, id, -amount * actions);
  let gained = addXp(profile, doing.trains, method.xp * actions, world);
  if (method.hpXp) gained += addXp(profile, "hitpoints", method.hpXp * actions, world);
  const keep = !(method.skill === "hunter" && !HUNTER_KEEPS.has(String(method.outputKey).replace(/_\d+$/, "")));
  if (method.output !== null && keep) addItem(profile, method.output, method.makes * actions);
  for (const [id, amount] of method.loot) addItem(profile, id, amount * actions);
  return gained;
}

const STYLE_SKILLS = { melee: () => D.MELEE, ranged: () => ["ranged"], magic: () => ["magic"] };

function playBoss(profile, doing, minutes, world) {
  const boss = D.file("bosses.json").bosses.find((entry) => entry.key === doing.key);
  if (!boss) return (doing.left = 0);
  const kills = Math.floor((boss.kph ?? 10) * minutes / 60 * (0.7 + Math.random() * 0.5) + Math.random());
  doing.kills += kills;
  // About 4 XP a hitpoint: a kill's worth, by its combat level.
  const xp = kills * Math.max(50, (boss.combat ?? 70) * 30);
  const skills = (STYLE_SKILLS[boss.style] ?? STYLE_SKILLS.melee)();
  let gained = 0;
  for (const skill of skills) gained += addXp(profile, skill, xp / skills.length, world);
  gained += addXp(profile, "hitpoints", xp / 3, world);
  addItem(profile, D.COINS(), -Math.floor((boss.supplies ?? 0) * minutes / 60 / 2));
  addItem(profile, D.COINS(), kills * Math.max(2_000, Math.floor((boss.commonCoins ?? boss.supplies ?? 20_000) / Math.max(1, boss.kph ?? 10) * 1.6)));
  for (const [name, rate] of boss.uniques ?? []) {
    if (kills > 0 && Math.random() < 1 - (1 - 1 / Math.max(1, Number(rate) || 1)) ** kills) {
      const id = D.itemId(name);
      if (id !== null) {
        addItem(profile, id, 1);
        world.note(profile, `got a ${name} from ${boss.name}!`, true);
      }
    }
  }
  if (!doing.died && Math.random() < (boss.risk ?? 0.02) * minutes / 30) {
    doing.died = true;
    doing.left = 0;
    profile.record.deaths++;
    addItem(profile, D.COINS(), -Math.floor(coinsOf(profile) * 0.05));
  }
  return gained;
}

function playSlayer(profile, doing, minutes, world) {
  const slayer = D.file("bosses.json").slayer;
  const at = level(profile, "slayer");
  const rate = [...(slayer.xpPerHour ?? [[1, 12000]])].reverse().find(([from]) => at >= from)?.[1] ?? 12000;
  const xp = rate * minutes / 60;
  let gained = addXp(profile, "slayer", xp, world);
  const skill = fightSkill(profile);
  if (skill) gained += addXp(profile, skill, xp * (slayer.combatXpRatio ?? 3), world);
  gained += addXp(profile, "hitpoints", xp * (slayer.combatXpRatio ?? 3) / 3, world);
  addItem(profile, D.COINS(), Math.floor(minutes * (200 + at * 30)));
  return gained;
}

function playMinigame(profile, doing, minutes, world) {
  const game = D.file("minigames.json")[doing.key];
  if (!game) return (doing.left = 0);
  const games = Math.floor(game.gamesPerHour * minutes / 60 + Math.random());
  doing.games += games;
  let gained = 0;
  for (const [skill, perLevel] of Object.entries(game.xpPerGamePerLevel ?? {})) gained += addXp(profile, skill, games * perLevel * level(profile, skill) / 10, world);
  for (const [skill, amounts] of Object.entries(game.xpPerGame ?? {})) {
    const [base, spread] = Array.isArray(amounts) ? amounts : [amounts, 0];
    gained += addXp(profile, skill, games * (base + Math.random() * spread), world);
  }
  for (const [skill, perHour] of Object.entries(game.xpPerHour ?? {})) gained += addXp(profile, skill, perHour * minutes / 60, world);
  for (const [name, low, high, chance] of game.loot ?? []) {
    for (let roll = 0; roll < games; roll++) {
      if (Math.random() * (chance ?? 10) < 1) addItem(profile, D.itemId(name), Math.round(low + Math.random() * ((high ?? low) - low)));
    }
  }
  for (const [name, rate] of game.uniques ?? []) {
    if (games > 0 && Math.random() < 1 - (1 - 1 / Math.max(1, Number(rate) || 1)) ** games) {
      const id = D.itemId(name);
      if (id !== null && !profile.items[id]) {
        addItem(profile, id, 1);
        world.note(profile, `got a ${name} at ${game.name}!`, true);
      }
    }
  }
  return gained;
}

function playPk(profile, doing, minutes, world) {
  const combat = D.combatOf(profile.xp);
  const fights = Math.floor(minutes / 6 + Math.random());
  let gained = 0;
  for (let fight = 0; fight < fights; fight++) {
    const odds = 0.35 + Math.min(0.3, (combat - 70) / 150);
    if (Math.random() < odds) {
      doing.kills++;
      profile.record.kills++;
      addItem(profile, D.COINS(), Math.floor(5_000 + Math.random() * combat * 1_500));
      const skill = fightSkill(profile) ?? "hitpoints";
      gained += addXp(profile, skill, 1_000 + combat * 40, world);
    } else if (Math.random() < 0.45) {
      doing.deaths++;
      profile.record.deaths++;
      addItem(profile, D.COINS(), -Math.min(coinsOf(profile), Math.floor(10_000 + combat * 1_000)));
      doing.left = 0;
      break;
    }
  }
  return gained;
}

const PLAY = { work: playWork, boss: playBoss, slayer: playSlayer, minigame: playMinigame, pk: playPk };

/** Sells what it has no use for at the end of a job (ironmen keep everything): coins at value. */
function sellSpare(profile) {
  if (iron(profile)) return;
  const inputs = new Set(methods().flatMap((method) => method.inputs.map(([id]) => id)));
  const tools = new Set(methods().flatMap((method) => method.tools));
  for (const [key, amount] of Object.entries(profile.items)) {
    const id = Number(key);
    if (id === D.COINS() || tools.has(id) || inputs.has(id)) continue;
    const price = D.priceOf(id);
    if (price <= 0 || price * amount < 1_000) continue;
    addItem(profile, id, -amount);
    addItem(profile, D.COINS(), Math.floor(price * amount * 0.97));
  }
}

function finish(profile, nowMs, world) {
  const doing = profile.doing;
  if (!doing) return;
  if (Array.isArray(doing.at)) profile.lastPlace = doing.at;
  sellSpare(profile);
  if (doing.kind === "quest" && !profile.quests.includes(doing.key)) {
    profile.quests.push(doing.key);
    profile.qp += 1;
    profile.record.quests++;
    world.note(profile, `completed ${doing.label.replace(/^Questing: /, "")}`);
  } else if (doing.kind === "boss" && doing.kills > 0) {
    profile.record.bossKills[doing.key] = (profile.record.bossKills[doing.key] ?? 0) + doing.kills;
    world.note(profile, `${doing.died ? "died at" : "finished a trip to"} ${doing.label.replace(/^Killing /, "")}: ${doing.kills} kills`);
  } else if (doing.kind === "minigame" && doing.games > 0) {
    profile.record.games[doing.key] = (profile.record.games[doing.key] ?? 0) + doing.games;
  } else if (doing.kind === "pk") {
    if (doing.kills || doing.deaths) world.note(profile, `PK trip: ${doing.kills} kills, ${doing.deaths} deaths`);
  }
  if (doing.xp > 0) profile.record.jobs++;
  profile.doing = null;
}

/** Plays `minutes` of its time, job after job. */
function play(profile, minutes, nowMs, world) {
  let left = minutes;
  for (let guard = 0; left > 0.01 && guard < 20; guard++) {
    if (!profile.doing || profile.doing.left <= 0.01) {
      profile.doing = pickJob(profile, nowMs, world);
      world.place(profile);
    }
    const doing = profile.doing;
    const used = Math.min(left, doing.left);
    doing.left -= used;
    left -= used;
    const gained = PLAY[doing.kind]?.(profile, doing, used, world) ?? 0;
    doing.xp += gained;
    if (doing.left <= 0.01) finish(profile, nowMs, world);
  }
  // A job that ended with the turn: the next one starts now, so near mode can place it.
  if (!profile.doing) {
    profile.doing = pickJob(profile, nowMs, world);
    world.place(profile);
  }
}

// ---------------------------------------------------------------------------------------------
// The world
// ---------------------------------------------------------------------------------------------

/**
 * The background world over a roster. `place(profile)` (near mode's) puts a new job on the map;
 * `isLive(profile)` says the profile is in the game (its time is played there, not here).
 */
function createWorld({ roster, settings = {}, place = () => {}, isLive = () => false, log = () => {} }) {
  let cursor = 0;
  const feed = [];
  const stats = { steps: 0, played: 0, peakMs: 0 };
  const world = {
    roster,
    feed,
    stats,
    settings: { membersTotalLevel: 300, budgetMs: STEP_BUDGET_MS, ...settings },
    place: (profile) => {
      try {
        place(profile);
      } catch (error) {
        log("living_place_failed", { bot: profile.name, error: error.message });
      }
    },
    /** A line on the world's feed and the profile's own. */
    note(profile, text, loud = false) {
      const line = `${profile.name} ${text}`;
      feed.push({ at: Date.now(), text: line, loud });
      if (feed.length > FEED_KEPT) feed.splice(0, feed.length - FEED_KEPT);
      (profile.feed ??= []).push(text);
      if (profile.feed.length > PROFILE_FEED_KEPT) profile.feed.splice(0, profile.feed.length - PROFILE_FEED_KEPT);
    },
    /** Plays its turn now, whatever the time since its last (near mode: before it logs in). */
    catchUp(profile, nowMs = Date.now()) {
      const elapsed = Math.min(GAP_MS, Math.max(0, nowMs - (profile.lastAt || nowMs)));
      profile.lastAt = nowMs;
      if (elapsed >= MINUTE_MS / 4) play(profile, elapsed / MINUTE_MS, nowMs, world);
    },
    /** One step: as many profiles' turns as fit the budget. */
    step(nowMs = Date.now()) {
      const bots = roster.bots;
      if (!bots.length) return;
      const started = performance.now();
      let looked = 0;
      let played = 0;
      while (looked < bots.length && played < STEP_MAX_PROFILES && performance.now() - started < world.settings.budgetMs) {
        const profile = bots[cursor];
        cursor = (cursor + 1) % bots.length;
        looked++;
        if (isLive(profile)) continue;
        const elapsed = nowMs - (profile.lastAt || 0);
        // Away longer than the gap (a restart, a long break): it starts again from now.
        if (elapsed > GAP_MS) {
          profile.lastAt = nowMs;
          if (!profile.doing) {
            profile.doing = pickJob(profile, nowMs, world);
            world.place(profile);
          }
          continue;
        }
        if (elapsed < MIN_STEP_MS) continue;
        profile.lastAt = nowMs;
        try {
          play(profile, elapsed / MINUTE_MS, nowMs, world);
        } catch (error) {
          profile.doing = null;
          log("living_play_failed", { bot: profile.name, error: error.message });
        }
        played++;
      }
      stats.steps++;
      stats.played += played;
      stats.peakMs = Math.max(stats.peakMs, performance.now() - started);
    },
  };
  return world;
}

module.exports = {
  createWorld, methods, methodByKey, workChoices, pickJob, play, finish, nextQuest, bossChoices, minigameChoices, addXp, addItem,
  MINUTE_MS, GAP_MS,
};
