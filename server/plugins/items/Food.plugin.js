/**
 * Eating. What each food does is plugins/items/data/food.json, keyed by cache name or an
 * exact item id when same-name foods differ; the format is in docs/food.md.
 *
 * Wiki (Food, Food/Fast foods): eating adds 3 ticks to the attack timer (2 for combo foods)
 * and blocks the next bite for the food's eat delay, 3 ticks unless it is a fast food. Combo
 * foods have their own timer, so one can follow ordinary food (and a potion) in the same tick.
 * The messages and the food-eaten counter (varp tracking_food_eaten) follow rsprox recordings.
 */
const DATA = require("./data/food.json");
const { cookables } = require("../skills/data/cooking.json");
const SkillActions = require("../skills/SkillActions");
const {
  restoreRunEnergy,
  curePoisonAndVenom,
  curePoison,
  boostSkill,
  lowerSkillByCurrent,
  lowerSkillByMax,
  restoreSkillToBaseWithFormula,
} = require("./ConsumableEffects");
const { allowsBlightedItems, isBlightedItem } = require("./BlightedItems");

const EAT_OPTION = "Eat";
const EAT_ANIMATION = 829; // human_eat
// Ticks eating adds to the attack timer; combo foods add 2 (Wiki: Food).
const ATTACK_DELAY = 3;
const COMBO_ATTACK_DELAY = 2;
const EAT_DELAY = 3;
const COMBO_DELAY = 3;
const HEAL_MESSAGE = "It heals some health.";
/** tracking_food_eaten: every bite of food counts, drinks do not (rsprox recordings). */
const VARP_FOOD_EATEN = 4518;
const FOOD_EATEN_ATTRIBUTE = "food:eaten";

/** Each eatable name -> its food and which bite it is (0 for the first). */
const FOODS_BY_NAME = new Map();
const FOODS_BY_ID = new Map();
let cookedFoodIds;
for (const food of DATA.foods) {
  if (Number.isInteger(food.itemId)) {
    FOODS_BY_ID.set(food.itemId, { food, bite: 0 });
    continue;
  }
  const names = Array.isArray(food.bites) ? food.bites : [food.name];
  names.forEach((name, bite) => FOODS_BY_NAME.set(name, { food, bite }));
}

let pluginApi;
let core;
/** Cache item ids by name, for leftovers and same-name bites; built on first use. */
let idsByName;
/** Each player's pending second hunter-meat heal: a newer meat replaces it. */
const pendingSecondHeals = new WeakMap();

function init(api) {
  pluginApi = api;
  core = api.core;
  cookedFoodIds = undefined;
}

/** An item's name, or undefined for a note, a placeholder or no item at all. */
function itemName(itemId) {
  if (!core?.CacheDefinitions.hasItem(itemId)) return undefined;
  const definition = core.CacheDefinitions.getItem(itemId);
  return definition && definition.noteTemplate < 0 && definition.placeholderTemplate < 0 ? definition.name : undefined;
}

/** The food an item is and which bite, or undefined. */
function foodBite(itemId) {
  const name = itemName(itemId);
  const exact = FOODS_BY_ID.get(itemId);
  const entry = exact?.food.name === name ? exact : FOODS_BY_NAME.get(name);
  if (!entry || typeof entry.food.bites !== "number") return entry;
  // Bites that share one name: its ids, lowest first, are the bites in order.
  const bite = idsFor(entry.food.name).indexOf(itemId);
  return bite < 0 ? undefined : { food: entry.food, bite };
}

function idsFor(name) {
  if (!idsByName) {
    const wanted = new Set(FOODS_BY_NAME.keys());
    for (const food of DATA.foods) if (food.leaves) wanted.add(food.leaves);
    idsByName = new Map();
    const { items } = core.CacheDefinitions.getCounts();
    for (let id = 0; id < items; id++) {
      const name = itemName(id);
      if (!wanted.has(name)) continue;
      if (!idsByName.has(name)) idsByName.set(name, []);
      idsByName.get(name).push(id);
    }
  }
  return idsByName.get(name) ?? [];
}

function isFoodItem(itemId) {
  return Number.isInteger(itemId) && itemId > 0 && foodBite(itemId) !== undefined;
}

function isComboFoodItem(itemId) {
  return foodBite(itemId)?.food.combo === true;
}

/** Every item id that is food. */
function foodItemIds() {
  return [...new Set([...FOODS_BY_NAME.keys()].flatMap(idsFor).concat(
    [...FOODS_BY_ID.keys()].filter(isFoodItem),
  ))];
}

/** What the bite leaves in its slot: the next bite, the dish, or nothing. */
function leftover(food, bite) {
  const count = Array.isArray(food.bites) ? food.bites.length : food.bites ?? 1;
  if (bite + 1 < count) {
    if (Array.isArray(food.bites)) return idsFor(food.bites[bite + 1])[0];
    return idsFor(food.name)[bite + 1];
  }
  return food.leaves ? idsFor(food.leaves)[0] : undefined;
}

/** The slot the leftover goes to: the eaten slot, or for a `leavesInFreeSlot` vessel the first free one. */
function vesselSlot(inventory, food, bite, slot) {
  if (!food.leavesInFreeSlot || !isLastBite(food, bite)) return slot;
  const items = inventory.getItems();
  for (let index = 0; index < slot; index++) {
    const item = items[index];
    if (!item || item.getId() < 0 || item.getAmount() <= 0) return index;
  }
  return slot;
}

function isLastBite(food, bite) {
  const count = Array.isArray(food.bites) ? food.bites.length : food.bites ?? 1;
  return bite + 1 >= count;
}

/**
 * "food:container" { itemId, container }: the dish or other leftover a food ends in (its `leaves`),
 * for content that spoils a whole food (Mort Myre's ghasts rot a pie to its dish and rotten food).
 */
function answerContainer(request) {
  const found = foodBite(request?.itemId);
  if (!found?.food.leaves) return;
  const container = idsFor(found.food.leaves)[0];
  if (Number.isInteger(container)) request.container = container;
}

const FOOD_SKILL_DELAY = 3;
// Wiki (Tick manipulation): only the cooked karambwan; other combo foods (battas, crunchies, paddlefish...) delay by 3.
const KARAMBWAN_SKILL_DELAY = 2;

function eatDelay(food, bite) {
  if (Array.isArray(food.eatDelay)) return food.eatDelay[bite] ?? EAT_DELAY;
  return food.eatDelay ?? EAT_DELAY;
}

/** A skill named in the data ("farming"). */
function skill(name) {
  return core.Skill[name.toUpperCase()];
}

/**
 * Wiki: Anglerfish heals by the eater's Hitpoints level, at most 22. The level they levelled up
 * to, not the health left in it: a low-HP 99 still gets the 99 heal.
 */
function getAnglerfishHeal(hitpointsLevel) {
  let c = 2;
  if (hitpointsLevel >= 25) c = 4;
  if (hitpointsLevel >= 50) c = 6;
  if (hitpointsLevel >= 75) c = 8;
  if (hitpointsLevel >= 93) c = 13;
  return Math.min(22, Math.floor(hitpointsLevel / 10 + c));
}

/**
 * Wiki (Anglerfish, Haddock): a food that overheals cannot do so while its eater is in combat in
 * a PvP area, with either a player or an NPC; everywhere else the heal may raise Hitpoints above
 * the base maximum.
 */
function canOverheal(player) {
  if (!core.Wilderness.isPvpArea(player?.getLocation?.())) {
    return true;
  }
  const combat = player.getCombat?.();
  return combat?.getTarget?.() == null && combat?.getAttacker?.() == null;
}

/**
 * How far a food's `overheal` ({ percent, max }) may lift Hitpoints above the base level: a share of
 * the level, rounded down, at most `max` (Wiki: haddock 20% or 10, whichever is lower).
 */
function overhealAllowance(overheal, maxHp) {
  if (!overheal) return 0;
  return Math.min(overheal.max, Math.floor((maxHp * overheal.percent) / 100));
}

/**
 * The heal of a bite, from the data: a number, a { min, max } roll, { flat, percent } of
 * Hitpoints level, or `lowestOf`. `levels` (skill name -> base level) feeds `lowestOf`: the lowest of each
 * skill's level divided by its number, rounded as `round` says (the Neypotzli foods).
 */
function healAmount(heal, maxHp, random = Math.random, levels = () => 0) {
  if (typeof heal === "number") return heal;
  if (!heal) return 0;
  if (heal.min !== undefined) return heal.min + Math.floor(random() * (heal.max - heal.min + 1));
  if (heal.lowestOf) {
    const lowest = Math.min(...Object.entries(heal.lowestOf).map(([name, divisor]) => levels(name) / divisor));
    return heal.round === "nearest" ? Math.round(lowest) : Math.floor(lowest);
  }
  return (heal.flat ?? 0) + Math.floor((maxHp * (heal.percent ?? 0)) / 100);
}

/** A player's base level by skill name, for `lowestOf` heals. */
function baseLevels(player) {
  return (name) => player.getSkillManager().getMaxLevel(skill(name));
}

function healBy(player, amount, overheal = 0) {
  if (!(amount > 0)) return 0;
  const skills = player.getSkillManager();
  const current = skills.getCurrentLevel(core.Skill.HITPOINTS);
  const cap = Math.max(current, skills.getMaxLevel(core.Skill.HITPOINTS) + overheal);
  const next = Math.min(current + amount, cap);
  player.setHitpoints(next);
  return next - current;
}

function applyStats(player, effect) {
  for (const [name, amount] of Object.entries(effect.boost ?? {})) {
    boostSkill(player, skill(name), typeof amount === "number" ? amount : amount.flat ?? 0,
      typeof amount === "number" ? 0 : amount.percent ?? 0);
  }
  // A food's drain stops at 1 (Wiki: Kebab), a wine's at 0 (`drainTo`; rsprox 227/910392 t692: Attack 1 to 0).
  for (const [name, amount] of Object.entries(effect.drain ?? {})) {
    lowerSkillByCurrent(player, skill(name), typeof amount === "number" ? amount : amount.flat ?? 0,
      typeof amount === "number" ? 0 : amount.percent ?? 0, effect.drainTo ?? 1);
  }
  for (const [name, amount] of Object.entries(effect.restore ?? {})) {
    restoreSkillToBaseWithFormula(player, skill(name), typeof amount === "number" ? amount : amount.flat ?? 0,
      typeof amount === "number" ? 0 : amount.percent ?? 0);
  }
  // A number, or { min, max } percent rolled per bite (White tree fruit: 5-10%).
  const energy = effect.runEnergy?.min !== undefined
    ? effect.runEnergy.min + Math.floor(Math.random() * (effect.runEnergy.max - effect.runEnergy.min + 1))
    : effect.runEnergy;
  if (energy) restoreRunEnergy(player, energy);
  if (effect.stamina) pluginApi.emitCustomEvent("potions:apply-stamina", { player, energy: 20 });
  if (effect.cureVenom) curePoisonAndVenom(player);
  else if (effect.curePoison) curePoison(player);
}

/**
 * Wiki (Araxyte venom sac): poison immunity for 11.7 minutes, 39 of the 18-second steps, the first of them
 * venom immunity too. A stronger dose already running is kept. The venom immunity ends on the next pulse of
 * the shared poison clock, which the sac does not restart (rsprox 1094: the message follows 15 ticks later);
 * CombatPoisonEffect sends that line, as it does for every dose.
 */
function startPoisonDose(player, seconds) {
  const timer = player.getCombat().getPoisonImmunityTimer();
  if (timer.secondsRemaining() < seconds) timer.start(seconds);
}

/** Wiki (Kebab): a random skill but Hitpoints, never drained below 1 nor when 2 or lower. */
function drainRandomSkill(player, amount, random) {
  const skills = core.Skill.values().filter((s) => s !== core.Skill.HITPOINTS);
  const target = skills[Math.floor(random() * skills.length)];
  if (player.getSkillManager().getCurrentLevel(target) <= 2) return undefined;
  lowerSkillByMax(player, target, amount, 0, 1);
  return target;
}

/** One outcome of a food with an effect table (kebabs), by weight. */
function rollOutcome(outcomes, random) {
  const total = outcomes.reduce((sum, outcome) => sum + outcome.weight, 0);
  let roll = random() * total;
  return outcomes.find((outcome) => (roll -= outcome.weight) < 0) ?? outcomes[outcomes.length - 1];
}

/** The second heal of a hunter meat, 7 ticks on; eating another one first replaces it. */
function scheduleSecondHeal(player, then, itemId) {
  const token = {};
  pendingSecondHeals.set(player, token);
  core.TaskManager.submit(new core.CountdownTask(player, then.ticks, () => {
    if (pendingSecondHeals.get(player) !== token || player.getHitpoints() <= 0) return;
    pendingSecondHeals.delete(player);
    const hitpointsBefore = player.getHitpoints();
    const heal = healBy(player, then.heal);
    applyStats(player, then);
    // This is a completed delayed effect, not another bite (diaries/counters count food:eaten).
    pluginApi.emitCustomEvent("food:delayed-heal", { player, itemId, hitpointsBefore, heal, restores: then.heal });
  }));
}

function countBite(player) {
  const eaten = (player.getAttribute(FOOD_EATEN_ATTRIBUTE) ?? 0) + 1;
  player.setAttribute(FOOD_EATEN_ATTRIBUTE, eaten);
  player.getPacketSender().sendConfig(VARP_FOOD_EATEN, eaten);
}

function sendFoodEaten({ player }) {
  const eaten = player.getAttribute(FOOD_EATEN_ATTRIBUTE);
  if (eaten > 0) player.getPacketSender().sendConfig(VARP_FOOD_EATEN, eaten);
}

/** Waits on the eat or combo timer; refuses where food can't be eaten. True when it may go ahead. */
function mayEat(player, itemId, food) {
  if (pluginApi.emitCanEat(player, itemId) === false) {
    // "food:refusal-line" { player, itemId, message }: whoever refused it may have their own line. Nothing spoils ("food:refused" below).
    const refused = { player, itemId, message: "You cannot eat here." };
    pluginApi.emitCustomEvent("food:refusal-line", refused);
    player.sendMessage(refused.message);
    return false;
  }
  const refusal = food.refusedIn?.[player.getArea?.()?.getName?.()];
  if (refusal) {
    player.sendMessage(refusal);
    return false;
  }
  if (food.area) {
    // The area's owner may give its own refusal (a seasonal food that has gone off).
    const request = { player, area: food.area, itemId, inside: false, message: "You cannot eat these supplies here." };
    pluginApi.emitCustomEvent("food:area", request);
    if (!request.inside) {
      player.sendMessage(request.message);
      // "food:refused" { player, itemId, area }: the area said no, for a food that spoils out of it.
      pluginApi.emitCustomEvent("food:refused", { player, itemId, area: food.area });
      return false;
    }
  }
  const timers = player.getTimers();
  if (timers.has(core.TimerKey.STUN)) {
    const check = { player, kind: "food", allowed: false };
    pluginApi?.emitCustomEvent?.("stun:allow-consume", check);
    if (!check.allowed) {
      player.sendMessage("You're currently stunned!");
      return false;
    }
  }
  if (timers.has(food.combo ? core.TimerKey.KARAMBWAN : core.TimerKey.FOOD)) return false;
  if (isBlightedItem(core, itemId) && !allowsBlightedItems(core, player)) {
    player.sendMessage(`The ${itemName(itemId).toLowerCase()} can be eaten only in the Wilderness.`);
    return false;
  }
  return true;
}

function attackDelay(player, food) {
  return (food.combo ? COMBO_ATTACK_DELAY : food.attackDelay ?? ATTACK_DELAY) - (core.PrayerHandler.metabolising(player) ? 1 : 0);
}

function startTimers(player, food, bite) {
  const timers = player.getTimers();
  timers.extendOrRegister(core.TimerKey.FOOD, eatDelay(food, bite));
  player.getCombat().delayAttack(attackDelay(player, food));
  if (food.combo) {
    timers.registers(core.TimerKey.KARAMBWAN, COMBO_DELAY);
    timers.registers(core.TimerKey.POTION, COMBO_DELAY);
  }
}

/** Heals and applies the food's effects; returns the messages to show after the eat message. */
function applyFood(player, food, random = Math.random, foodEvent = {}) {
  const skills = player.getSkillManager();
  const maxHp = skills.getMaxLevel(core.Skill.HITPOINTS);
  const after = [];
  if (food.outcomes) {
    const outcome = rollOutcome(food.outcomes, random);
    foodEvent.restores = healAmount(outcome.heal, maxHp, random, baseLevels(player));
    const healed = healBy(player, foodEvent.restores);
    applyStats(player, outcome);
    const drained = outcome.drainRandom ? drainRandomSkill(player, outcome.drainRandom, random) : undefined;
    // A healing outcome eaten at full Hitpoints sends `fullHealthMessage` in place of its line, or nothing
    // when that is null (Wiki, Kebab: "It heals some health." "does not appear if you eat at full Hitpoints";
    // Varlamorian kebab: the good and some-health lines are "instead "It doesn't seem to do a lot."").
    const fullHealth = outcome.heal !== undefined && healed <= 0 && outcome.fullHealthMessage !== undefined;
    const message = fullHealth ? outcome.fullHealthMessage : outcome.message;
    if (message) after.push(message);
    if (outcome.drainMessage && (drained || outcome.drain)) {
      after.push(outcome.drainMessage.replace("{skill}", drained?.getName?.() ?? ""));
    }
    return after;
  }
  let healed;
  if (food.special === "anglerfish") {
    const amount = getAnglerfishHeal(maxHp);
    foodEvent.restores = amount;
    healed = healBy(player, amount, canOverheal(player) ? amount : 0);
  } else {
    const allowance = canOverheal(player) ? overhealAllowance(food.overheal, maxHp) : 0;
    healed = healBy(player, healAmount(food.heal, maxHp, random, baseLevels(player)), allowance);
  }
  // Wiki (Nettle tea): at full Hitpoints it restores no run energy.
  applyStats(player, food.runEnergyIfHealed && healed <= 0 ? { ...food, runEnergy: 0 } : food);
  if (food.poisonImmunity) {
    const immunity = player.getCombat().getPoisonImmunityTimer();
    immunity.protectBriefly(food.poisonImmunity, food.cureVenom === true);
  }
  if (food.poisonDose) startPoisonDose(player, food.poisonDose);
  if (food.venomDamage) player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(food.venomDamage, core.HitMask.GREEN)]);
  if (food.then) scheduleSecondHeal(player, food.then, foodEvent.itemId);
  const healMessage = food.healMessage === undefined ? HEAL_MESSAGE : food.healMessage;
  if (healed > 0 && healMessage) after.push(healMessage);
  // A food whose heal line carries its taste says the taste alone when it heals nothing (cooked mystery meat).
  else if (healed <= 0 && food.fullHealthMessage) after.push(food.fullHealthMessage);
  if (food.afterMessage) after.push(food.afterMessage);
  return after;
}

function eatMessage(food, bite, itemId) {
  if (Array.isArray(food.messages)) return food.messages[bite];
  return food.message ?? `You eat the ${itemName(itemId).toLowerCase()}.`;
}

/** Products of standard, experience-awarding fire and range recipes. */
function cookedFoods(cache) {
  const products = new Set();
  for (const { xp, gnomeTutorial, duringQuest, cooked } of cookables) {
    if (!(xp > 0) || gnomeTutorial || duringQuest) continue;
    const id = typeof cooked === "number" ? cooked : cache.getObjId(cooked);
    if (Number.isInteger(id) && id > 0) products.add(id);
  }
  return products;
}

/** Ordinary food gives a fixed heal without secondary effects or special consumption rules. */
function ordinaryFood(food, item, itemId) {
  return Number.isInteger(food.heal) && food.heal > 0 && (food.option ?? EAT_OPTION) === EAT_OPTION
    && !food.combo && !food.special && !food.overheal && !food.then && !food.outcomes && !food.area && !food.keeps
    && !food.boost && !food.drain && !food.restore && !food.runEnergy && !food.stamina
    && !food.curePoison && !food.cureVenom && !food.poisonImmunity && !food.poisonDose && !food.venomDamage
    && !item.isPresetItem?.() && !isBlightedItem(core, itemId);
}

/** Why an item that is no food isn't eaten: in chat, in a message box, or said by the player. */
function refuse(player, { message, box, says }) {
  if (message) return player.sendMessage(message);
  const { DialogueChainBuilder, PlayerDialogue, StatementDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(box ? new StatementDialogue(0, box) : new PlayerDialogue(0, says)));
}

function eat(event) {
  const { player, itemId, slot, clickType } = event;
  const option = core.CacheDefinitions.getItem(itemId)?.inventoryActions?.[clickType - 1];
  const refusal = DATA.inedible[itemName(itemId)];
  if (refusal && option === (refusal.option ?? EAT_OPTION)) {
    event.handled = true;
    refuse(player, refusal);
    return;
  }
  const found = foodBite(itemId);
  if (!found || option !== (found.food.option ?? EAT_OPTION)) return;
  event.handled = true;
  const { food, bite } = found;
  if (food.refuse) {
    player.sendMessage(food.refuse);
    return;
  }
  const inventory = player.getInventory();
  if (slot < 0 || slot >= inventory.capacity()) return;
  const item = inventory.getItems()[slot];
  if (item?.getId?.() !== itemId) return;
  if (!mayEat(player, itemId, food)) return;
  // "food:confirm": a quest may ask first (Recipe for Disaster's fishcake); it sets `held` and calls
  // `eat()` on a yes, which eats as this click would have.
  if (!event.confirmed) {
    // The food may have been moved while the question was open: eat it where it is now.
    const now = () => (inventory.getItems()[slot]?.getId?.() === itemId ? slot : inventory.getSlotForItemId(itemId));
    const request = { player, itemId, slot, held: false, eat: () => eat({ ...event, slot: now(), confirmed: true }) };
    pluginApi.emitCustomEvent("food:confirm", request);
    if (request.held) return;
  }

  startTimers(player, food, bite);
  if (!event.preserveInterface) player.getPacketSender().sendInterfaceRemoval();
  player.getSkillManager().stopSkillable();
  // Wiki Tick_manipulation: eating delays the skilling timer by 3 ticks, a cooked karambwan by 2.
  SkillActions.delaySkilling(pluginApi, player, itemId === core.ItemIdentifiers.COOKED_KARAMBWAN ? KARAMBWAN_SKILL_DELAY : FOOD_SKILL_DELAY);
  // A drink sends the liquid sound, as potions do (rsprox captures: bottle of wine and fruit blast send
  // 2401, Bandit-HaxUnit's local rsprox recording 20261111T225402-5ab63b4 (revision 242) ticks 26 and 37).
  // Braindeath 'rum' `crunches` as food does (Wiki, rev 15429602).
  core.Sounds.sendSound(player, food.option === "Drink" && !food.crunches ? core.Sound.DRINK : core.Sound.FOOD_EAT);
  player.performAnimation(new core.Animation(EAT_ANIMATION));

  const message = eatMessage(food, bite, itemId);
  const meta = item.getMeta();
  const ordinary = ordinaryFood(food, item, itemId);
  // `keeps`: a food that is not used up (the corrupted shark).
  if (!food.keeps) inventory.deleteAtSlot(slot, 1, false);
  const next = leftover(food, bite);
  // What is left (the next bite, the pie dish) keeps the eaten item's meta: a preset pie leaves a preset half.
  // A `leavesInFreeSlot` drink's vessel goes to the first free slot once the drink is gone, which is
  // earlier than the drink's own slot when one is free (docs/food.md, Drinks eaten as food).
  if (next !== undefined) inventory.setItem(vesselSlot(inventory, food, bite, slot), new core.Item(next, 1, meta));
  inventory.refreshItems();

  const hitpointsBefore = player.getSkillManager().getCurrentLevel(core.Skill.HITPOINTS);
  const foodEvent = { player, itemId, hitpointsBefore, meta, ordinary, attackDelay: attackDelay(player, food) };
  // "food:eating": the bite is going ahead (every refusal is behind it); its effects follow, then "food:eaten".
  pluginApi.emitCustomEvent("food:eating", { player, itemId });
  const after = applyFood(player, food, Math.random, foodEvent);
  // The eat line and the lines after it (the heal line, kebab outcomes, drains) are spam messages, so the
  // game filter hides them; refusals above stay game messages. rsprox.net index: the captured eat lines
  // and "It heals some health." (38,575 sends) are type=spam, except the Araxyte venom sac's eat line
  // (865 sends, all gamemessage), and the Bottle of wine's two lines (game, Bandit-HaxUnit's local
  // rsprox recording 20261111T225402-5ab63b4 (revision 242) tick 26); both rows mark `"messageType": "game"`,
  // and their lines after the eat line are game too.
  // A food with `say` is also spoken overhead on the same tick: the cup of tea's "Aaah, nothing like a nice
  // cuppa tea!" ([say]), rsprox_transcripts/237/01104.txt tick 1286 and 237/04101.txt:114871 (Wiki: the
  // player exclaims it).
  const sender = player.getPacketSender();
  const send = food.messageType === "game"
    ? line => player.sendMessage(line)
    : line => sender.sendTypedMessage(core.ChatType.SPAM, line);
  // An anglerfish's heal line rides on the eat line itself ("You eat the anglerfish.<br>It heals
  // some health.", one spam packet: Blood_moon_rises_p1 ticks 967, 39841, 101448), unlike every
  // other food's separate heal line.
  const healLine = food.healMessage === undefined ? HEAL_MESSAGE : food.healMessage;
  if (food.special === "anglerfish" && after[0] === healLine) {
    send(`${message}<br>${after.shift()}`);
  } else {
    send(message);
  }
  // `sayWhenHealed`: only when the bite restored Hitpoints (Wiki, Ugthanki kebab: "Yum!" "if any hitpoints were
  // restored when eaten").
  const healedHitpoints = player.getSkillManager().getCurrentLevel(core.Skill.HITPOINTS) > hitpointsBefore;
  if (food.say && (!food.sayWhenHealed || healedHitpoints)) player.forceChat(food.say);
  for (const line of after) send(line);
  // Drinks leave tracking_food_eaten alone, where every bite of food in the same recordings raises it: jug of
  // wine (recs 1000216 ticks 2020-2032, 1000155 tick 3678, 1000359 tick 692), bottle of wine and fruit blast
  // (rec 1002587 ticks 26 and 37), cup of tea (recs 1104 tick 1286, 1001438, 4101), pineapple punch (rec 948
  // tick 18256). So do the Halloween 2020 candies (rsprox 229/00245: three eats, ticks 510, 603 and 607).
  if (food.option !== "Drink" && food.countsEaten !== false) countBite(player);
  const heal = player.getSkillManager().getCurrentLevel(core.Skill.HITPOINTS) - hitpointsBefore;
  // `heal` is what it healed (nothing at full health); `restores` what the food restores.
  const maxHp = player.getSkillManager().getMaxLevel(core.Skill.HITPOINTS);
  if (ordinary) {
    cookedFoodIds ??= cookedFoods(core.CacheDefinitions);
    foodEvent.cooked = cookedFoodIds.has(itemId);
    foodEvent.blightedAllowed = allowsBlightedItems(core, player);
  }
  foodEvent.heal = heal;
  foodEvent.restores ??= healAmount(food.heal?.max ?? food.heal, maxHp, () => 0, baseLevels(player));
  pluginApi.emitCustomEvent("food:eaten", foodEvent);
}

module.exports = {
  name: "Food",
  description: "Eating: heals, boosts, drains and cures from data/food.json, with eat delays, multi-bite foods, combo foods and the food-eaten counter.",
  ATTACK_DELAY,
  COMBO_ATTACK_DELAY,
  isFoodItem,
  isComboFoodItem,
  /** Which bite of which food an item id is, and how long that bite takes: bot nodes need both. */
  foodBite,
  eatDelay,
  foodItemIds,
  _test: {
    getAnglerfishHeal, canOverheal, overhealAllowance, healAmount, rollOutcome, foodBite, leftover, vesselSlot, eatDelay, applyFood,
    FOOD_EATEN_ATTRIBUTE,
  },
  register(api) {
    api.onCustomEvent("food:query-item", answerContent);
    init(api);
    api.persistAttribute(FOOD_EATEN_ATTRIBUTE);
    api.onPlayerLogin(sendFoodEaten);
    api.onItemAction(eat);
    api.onCustomEvent("food:container", answerContainer);
  },
};

function answerContent(request) {
  request.food = isFoodItem(request.id);
}
