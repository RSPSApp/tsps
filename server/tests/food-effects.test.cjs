// Run after `yarn build`: node --test tests/food-effects.test.cjs
const assert = require("node:assert/strict");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { TimerRepository } = require("../dist/util/timers/TimerRepository");
const { Location } = require("../dist/game/model/Location");
const Food = require("../plugins/items/Food.plugin");
const DATA = require("../plugins/items/data/food.json");

let core;
let eat;
const tasks = [];
let canEat = true;
let foodAreaAllowed = false;
const customEvents = [];

/**
 * Items with an Eat option that aren't in food.json, and why. Anything else the cache lets a
 * player eat must be in the data.
 */
const NOT_FOOD = {
  "Handled by another plugin": ["Poisoned cheese", "White pearl", "Honey locust"],
  "Not plain food: a quest, event or minigame item with its own effect (Wiki)": [
    "Abyssal potato", "Bruised banana", "Cave nightshade",
    "Chocolate strawberry", "Dwarven rock cake",
    "Infernal eel", "Jar of congealed blood", "Leechfin", "Leftovers", "Melted easter egg",
    "Mystery fruit", "Nightshade", "Poison karambwan", "Rock cake",
    "Rotten potato", "Spicy stew",
    "Servery cooked meat", "Servery meat pie", "Servery pineapple pizza", "Servery plain pizza",
    "Servery potato", "Servery stew",
  ],
  "Event sweets, not on the Wiki's food tables": [
    "Blue sweets", "Deep blue sweets", "Green sweets", "Pink sweets", "Red sweets", "White sweets",
  ],
  "Unobtainable: only in the game files (Wiki)": [
    "Equa toad's legs", "Odd batta", "Odd crunchies", "Odd gnomebowl", "Seasoned legs", "Spicy toad's legs",
    "Spicy worm", "Tangled toads' legs", "Unfinished batta", "Unfinished bowl", "Unfinished crunchy",
  ],
  "Sliced before eating (Wiki)": ["Watermelon"],
  "A New Leaf quest item (Wiki); the quest is not implemented": ["Communication cabbage"],
  "The Fractured Archive practice-mode consumable (Wiki: one per room entered, 20 Hitpoints and potion effects); not handed out yet": [
    "Guthixian root",
  ],
};

const customHandlers = new Map();

before(async () => {
  await CachePipeline.initialize();
  core = { ...PluginManager.getCoreApi(), TaskManager: { submit: (task) => tasks.push(task) } };
  Food.register({
    core,
    persistAttribute() {},
    onPlayerLogin() {},
    onItemAction: (handler) => { eat = handler; },
    onCustomEvent: (name, handler) => { customHandlers.set(name, handler); },
    emitCanEat: () => canEat,
    emitCustomEvent(name, request) {
      customEvents.push({ name, request });
      if (name === "food:area") request.inside = foodAreaAllowed;
    },
  });
});

const id = (name) => core.ItemIdentifiers[name];

/** A player with real timers and skills enough for eating, at `hp` of `maxHp` Hitpoints. */
function createPlayer({ hp = 50, maxHp = 99, at = new Location(3222, 3222, 0) } = {}) {
  const messages = [];
  const varps = new Map();
  const slots = Array.from({ length: 28 }, () => null);
  const attributes = new Map();
  const levels = new Map();
  const max = (skill) => (skill === core.Skill.HITPOINTS ? maxHp : 60);
  const level = (skill) => (skill === core.Skill.HITPOINTS ? hp : levels.get(skill) ?? max(skill));
  const timers = new TimerRepository();
  let energy = 50;
  let attackDelays = [];
  const said = [];
  const player = {
    messages, varps, slots, said,
    forceChat: (text) => said.push(text),
    give(slot, itemId) { slots[slot] = new core.Item(itemId, 1); },
    eat(slot) { eat({ player, itemId: slots[slot].getId(), slot, clickType: 1, item: slots[slot] }); },
    get hp() { return hp; },
    get energy() { return energy; },
    level,
    attackDelays: () => attackDelays,
    getInventory: () => ({
      capacity: () => 28,
      getItems: () => slots,
      deleteAtSlot(slot) { slots[slot] = null; },
      setItem(slot, item) { slots[slot] = item; },
      refreshItems() {},
    }),
    getTimers: () => timers,
    getCombat: () => ({
      delayAttack: (ticks) => attackDelays.push(ticks),
      getPoisonImmunityTimer: () => ({ protectBriefly(seconds, venom) { assert.equal(seconds, 18); assert.equal(venom, true); } }),
      getTarget: () => null,
      getAttacker: () => null,
    }),
    getPacketSender: () => ({
      sendInterfaceRemoval() {}, sendRunEnergy() {}, sendPoisonType() {}, sendSoundEffect() {},
      sendTypedMessage: (type, text) => messages.push(type === core.ChatType.SPAM ? `spam: ${text}` : text),
      sendConfig: (varp, value) => varps.set(varp, value),
    }),
    getSkillManager: () => ({
      stopSkillable() {},
      getCurrentLevel: level,
      getMaxLevel: max,
      increaseCurrentLevel: (skill, amount, cap) => levels.set(skill, Math.min(level(skill) + amount, cap)),
      decreaseCurrentLevel: (skill, amount, minimum) => levels.set(skill, Math.max(level(skill) - amount, minimum)),
    }),
    setHitpoints: (value) => { hp = value; },
    getHitpoints: () => hp,
    getRunEnergy: () => energy,
    setRunEnergy: (value) => { energy = value; },
    setPoisonDamage() {},
    setVenomed() {},
    getLocation: () => at,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    isPlayerBot: () => false,
    performAnimation() {},
    sendMessage: (text) => messages.push(text),
  };
  return player;
}

test("the data: every food and bite is an Eat item in the cache, and every Eat item is food or listed", () => {
  const eatNames = new Set(), options = new Map();
  const { items } = core.CacheDefinitions.getCounts();
  for (let itemId = 0; itemId < items; itemId++) {
    if (!core.CacheDefinitions.hasItem(itemId)) continue;
    const definition = core.CacheDefinitions.getItem(itemId);
    if (definition.noteTemplate >= 0 || definition.placeholderTemplate >= 0) continue;
    options.set(definition.name, [...options.get(definition.name) ?? [], ...definition.inventoryActions ?? []]);
    if ((definition.inventoryActions ?? []).some(option => option === "Eat" || (option !== "Eat" && DATA.foods.some(food => food.name === definition.name && food.option === option)))) eatNames.add(definition.name);
  }
  const foodNames = new Set();
  for (const food of DATA.foods) {
    for (const name of Array.isArray(food.bites) ? food.bites : [food.name]) {
      assert.ok(eatNames.has(name), `${name} is an Eat item`);
      foodNames.add(name);
    }
    if (food.leaves) {
      const count = Array.isArray(food.bites) ? food.bites.length : food.bites ?? 1;
      assert.ok(Food._test.leftover(food, count - 1) > 0, `${food.name} leaves a ${food.leaves}`);
    }
  }
  const listed = new Set([...Object.values(NOT_FOOD).flat(), ...Object.keys(DATA.inedible)]);
  for (const [name, { option = "Eat" }] of Object.entries(DATA.inedible)) {
    assert.ok(options.get(name).includes(option), `${name} has the option ${option}`);
  }
  for (const name of listed) assert.ok(!foodNames.has(name), `${name} is both food and not food`);
  const missing = [...eatNames].filter((name) => !foodNames.has(name) && !listed.has(name));
  assert.deepEqual(missing, [], "Eat items with no food entry and no reason");
});

test("food lookup rejects missing and invalid ids, notes and non-food items", () => {
  for (const itemId of [undefined, null, NaN, {}, -1, String(id("SHARK")), 385.5, id("SHARK_2"), id("COINS"),
    id("STALE_BAGUETTE")]) {
    assert.equal(Food.isFoodItem(itemId), false, `not food: ${String(itemId)}`);
  }
  assert.equal(Food.isFoodItem(id("SHARK")), true);
  assert.ok(Food.foodItemIds().includes(id("SHARK")));
});

test("heals and combo foods follow the Wiki (the issue's corrections included)", () => {
  const heal = (name) => Food._test.foodBite(id(name)).food.heal;
  assert.equal(heal("CAKE"), 4);
  assert.equal(heal("CHEESE"), 2);
  assert.equal(heal("TUNA_POTATO"), 22);
  assert.equal(heal("MEAT_PIZZA"), 8);
  assert.equal(heal("_1_2_MEAT_PIZZA"), 8);
  assert.equal(heal("BREAD"), 5);
  assert.equal(heal("RAINBOW_FISH"), 11);
  assert.equal(heal("LAVA_EEL"), 11);
  assert.deepEqual(heal("CAVE_EEL"), { min: 8, max: 12 });
  for (const name of ["BAGUETTE", "TRIANGLE_SANDWICH", "SQUARE_SANDWICH", "ROLL"]) assert.equal(heal(name), 6);
  for (const [name, value] of [["WORM_CRUNCHIES", 8], ["CHOCCHIP_CRUNCHIES", 7], ["TOAD_BATTA", 11],
    ["CHOCOLATE_BOMB", 15], ["COOKED_KARAMBWAN", 18], ["HALIBUT", 20]]) {
    const { food } = Food._test.foodBite(id(name));
    assert.equal(food.heal, value, name);
    assert.equal(food.combo, true, `${name} is a combo food`);
  }
  assert.equal(Food._test.healAmount({ flat: 1, percent: 6 }, 99), 6, "strawberry at 99");
  assert.equal(Food._test.healAmount({ flat: 1, percent: 10 }, 99), 10, "sweetcorn at 99");
  assert.equal(Food._test.healAmount({ min: 8, max: 12 }, 99, () => 0.999), 12);
  // Cooked bream: the lower of Cooking/3 and Fishing/3, to the nearest (Wiki: 7 at 20 Fishing).
  const levels = (table) => (name) => table[name];
  const bream = { lowestOf: { cooking: 3, fishing: 3 }, round: "nearest" };
  assert.equal(Food._test.healAmount(bream, 99, Math.random, levels({ cooking: 99, fishing: 20 })), 7, "bream at 20 Fishing");
  assert.equal(Food._test.healAmount(bream, 99, Math.random, levels({ cooking: 99, fishing: 99 })), 33, "bream at 99");
  // Cooked moss lizard: the lower of Cooking/3 and Hunter/2, rounded down (Wiki).
  const lizard = { lowestOf: { cooking: 3, hunter: 2 } };
  assert.equal(Food._test.healAmount(lizard, 99, Math.random, levels({ cooking: 106, hunter: 70 })), 35, "lizard at 106/70");
});

test("bites: cakes, pies and pizzas go bite by bite with their eat delays, and leave the dish", () => {
  const bite = (name) => Food._test.foodBite(id(name));
  const cake = bite("CAKE");
  assert.deepEqual([0, 1, 2].map((n) => Food._test.eatDelay(cake.food, n)), [2, 2, 3]);
  assert.equal(Food._test.leftover(cake.food, 0), id("_2_3_CAKE"));
  assert.equal(Food._test.leftover(cake.food, 2), undefined, "the slice is the last bite");
  const pie = bite("HALF_A_MEAT_PIE");
  assert.equal(pie.bite, 1);
  assert.equal(Food._test.eatDelay(pie.food, 0), 1);
  assert.equal(Food._test.eatDelay(pie.food, 1), 2);
  assert.equal(Food._test.leftover(pie.food, 1), id("PIE_DISH"));
  assert.equal(Food._test.leftover(bite("STEW").food, 0), id("BOWL"));
  // Giant crab meat: five bites under one name, its ids lowest first.
  const crab = Food._test.foodBite(7521);
  assert.equal(crab.bite, 0);
  assert.equal(Food._test.leftover(crab.food, 0), 7523);
  assert.equal(Food._test.foodBite(7526).bite, 4);
  assert.equal(Food._test.leftover(crab.food, 4), undefined);
});

test("Halloween 2020 candies: no heal, the spam line and the overhead line, no food-eaten count (rsprox, Wiki)", () => {
  for (const colour of ["BLACK", "BLUE", "BROWN", "GREEN", "ORANGE", "PINK", "PURPLE", "RED", "WHITE"]) {
    const player = createPlayer();
    player.give(0, id(`${colour}_CANDY`));
    player.eat(0);
    // rsprox 229/00245 tick 510: "You eat the candy. Yum!" as type=spam, [say] "Ooh piece of candy.",
    // human_eat, sound 2393, the candy gone and no tracking_food_eaten change. Wiki: it doesn't heal.
    assert.equal(player.slots[0], null, `${colour} candy is eaten`);
    assert.equal(player.hp, 50, `${colour} candy heals nothing`);
    assert.deepEqual(player.messages, ["spam: You eat the candy. Yum!"]);
    assert.deepEqual(player.said, ["Ooh piece of candy."]);
    assert.equal(player.varps.has(4518), false, "tracking_food_eaten is left alone");
  }
});

test("eating a shark: animation, the messages, the food-eaten varp, 3 ticks on both timers (rsprox, Wiki)", () => {
  const player = createPlayer();
  player.give(0, id("SHARK"));
  player.eat(0);
  assert.equal(player.hp, 70);
  const eaten = customEvents.findLast(event => event.name === "food:eaten").request;
  assert.equal(eaten.hitpointsBefore, 50, "eating observers receive the HP before healing");
  assert.equal(eaten.heal, 20);
  assert.equal(eaten.ordinary, true);
  assert.equal(eaten.cooked, true);
  assert.equal(eaten.blightedAllowed, false);
  assert.equal(eaten.restores, 20, "league observers retain the food restoration amount");
  assert.equal(player.slots[0], null);
  assert.deepEqual(player.messages, ["spam: You eat the shark.", "spam: It heals some health."]);
  assert.equal(player.varps.get(4518), 1, "tracking_food_eaten");
  assert.deepEqual(player.attackDelays(), [3]);
  // "food:eating" comes once the bite goes ahead, before its heal; a refused bite sends none.
  const order = customEvents.map(event => event.name).filter(name => name === "food:eating" || name === "food:eaten");
  assert.deepEqual(order.slice(-2), ["food:eating", "food:eaten"]);
  const eatingBefore = customEvents.filter(event => event.name === "food:eating").length;
  player.give(1, id("SHARK"));
  player.eat(1);
  assert.ok(player.slots[1], "the eat delay blocks the next bite");
  assert.equal(customEvents.filter(event => event.name === "food:eating").length, eatingBefore, "no food:eating for a refused bite");

  const full = createPlayer({ hp: 99 });
  full.give(0, id("SHARK"));
  full.eat(0);
  assert.deepEqual(full.messages, ["spam: You eat the shark."], "no heal line at full Hitpoints");
  const fullEaten = customEvents.findLast(event => event.name === "food:eaten").request;
  assert.equal(fullEaten.hitpointsBefore, 99);
  assert.equal(fullEaten.heal, 0);
  assert.equal(fullEaten.restores, 20, "full HP still reports potential restoration to league tasks");
});

test("an anglerfish's heal line rides on the eat line (Blood_moon_rises_p1 ticks 967, 39841)", () => {
  const player = createPlayer();
  player.give(0, id("ANGLERFISH"));
  player.eat(0);
  assert.equal(player.slots[0], null, "the anglerfish is eaten");
  assert.ok(player.hp > 50, "the anglerfish heals");
  assert.deepEqual(player.messages, ["spam: You eat the anglerfish.<br>It heals some health."]);
});

test("a karambwan follows food in the same tick; a fast pie's 1-tick delay ends sooner", () => {
  const player = createPlayer({ hp: 10 });
  player.give(0, id("SHARK"));
  player.give(1, id("COOKED_KARAMBWAN"));
  player.eat(0);
  player.eat(1);
  assert.equal(player.hp, 48);
  assert.equal(customEvents.findLast(event => event.name === "food:eaten").request.ordinary, false);
  assert.deepEqual(player.attackDelays(), [3, 2]);
  assert.deepEqual(player.messages.filter((m) => m.startsWith("spam: You eat")), ["spam: You eat the shark.", "spam: You eat the Karambwan."]);

  const pie = createPlayer({ hp: 10 });
  pie.give(0, id("MEAT_PIE"));
  pie.eat(0);
  assert.equal(pie.slots[0].getId(), id("HALF_A_MEAT_PIE"));
  assert.equal(pie.getTimers().left(core.TimerKey.FOOD), 1);
  assert.deepEqual(pie.messages, ["spam: You eat half the meat pie.", "spam: It heals some health."]);
});

test("eating delays skilling 3 ticks, the cooked karambwan 2, and a combo food that is no karambwan 3 (Wiki: Tick manipulation)", () => {
  const delays = (name) => {
    const player = createPlayer({ hp: 10 });
    const before = customEvents.length;
    player.give(0, id(name));
    player.eat(0);
    return customEvents.slice(before).filter((event) => event.name === "skills:delay").map((event) => event.request.ticks);
  };
  assert.deepEqual(delays("SHARK"), [3]);
  assert.deepEqual(delays("COOKED_KARAMBWAN"), [2]);
  assert.deepEqual(delays("CHOCOLATE_BOMB"), [3]);
});

test("boosts and effects: wild pie, summer pie, jangerberries", () => {
  const player = createPlayer();
  player.give(0, id("WILD_PIE"));
  player.eat(0);
  assert.equal(player.level(core.Skill.SLAYER), 65);
  assert.equal(player.level(core.Skill.RANGED), 64);
  assert.equal(player.slots[0].getId(), id("HALF_A_WILD_PIE"));
  assert.equal(player.messages[0], "spam: You eat half the Wild pie.");

  const summer = createPlayer();
  summer.give(0, id("SUMMER_PIE"));
  summer.eat(0);
  assert.equal(summer.level(core.Skill.AGILITY), 65);
  assert.equal(summer.energy, 60);

  const berries = createPlayer();
  berries.give(0, id("JANGERBERRIES"));
  berries.eat(0);
  assert.equal(berries.level(core.Skill.ATTACK), 62);
  assert.equal(berries.level(core.Skill.DEFENCE), 59);
});

test("kebab: one outcome of the Wiki's table, by weight", () => {
  const { food } = Food._test.foodBite(id("KEBAB"));
  assert.equal(food.outcomes.reduce((sum, outcome) => sum + outcome.weight, 0), 32);
  assert.match(Food._test.rollOutcome(food.outcomes, () => 0).message, /amazing kebab/);
  assert.equal(Food._test.rollOutcome(food.outcomes, () => 0.5).message, "It heals some health.");
  const player = createPlayer();
  const after = Food._test.applyFood(player, food, () => 0.5);
  assert.equal(player.hp, 50 + 3 + 6, "3 + 7% of 99");
  assert.deepEqual(after, ["It heals some health."]);
});

test("hunter meat heals again 7 ticks later, and a newer one replaces the pending heal", () => {
  tasks.length = 0;
  const player = createPlayer({ hp: 10 });
  player.give(0, id("COOKED_DASHING_KEBBIT"));
  player.eat(0);
  assert.equal(player.hp, 23);
  assert.equal(tasks.length, 1);
  tasks[0].execute();
  assert.equal(player.hp, 33);
  assert.equal(player.energy, 60, "and 10 run energy");

  tasks.length = 0;
  const twice = createPlayer({ hp: 10 });
  twice.give(0, id("COOKED_WILD_KEBBIT"));
  twice.give(1, id("COOKED_GRAAHK"));
  twice.eat(0);
  twice.getTimers().cancel(core.TimerKey.FOOD);
  twice.eat(1);
  assert.equal(twice.hp, 22, "4 then 8");
  tasks[0].execute();
  assert.equal(twice.hp, 22, "the kebbit's second heal was replaced");
  tasks[1].execute();
  assert.equal(twice.hp, 28, "the graahk's 6");
});

test("refusals: whole pineapple, blighted food outside the Wilderness, and where food is barred", () => {
  const player = createPlayer();
  player.give(0, id("PINEAPPLE"));
  eat({ player, itemId: id("PINEAPPLE"), slot: 0, clickType: 4, item: player.slots[0] });
  assert.deepEqual(player.messages, ["You can't eat it whole; maybe you should cut it up."]);
  assert.ok(player.slots[0]);

  const blighted = createPlayer();
  blighted.give(0, id("BLIGHTED_MANTA_RAY"));
  blighted.eat(0);
  assert.deepEqual(blighted.messages, ["The blighted manta ray can be eaten only in the Wilderness."]);
  const wild = createPlayer({ at: new Location(3100, 3600, 0) });
  wild.give(0, id("BLIGHTED_MANTA_RAY"));
  wild.eat(0);
  assert.equal(wild.slots[0], null);

  canEat = false;
  const barred = createPlayer();
  barred.give(0, id("SHARK"));
  barred.eat(0);
  canEat = true;
  assert.deepEqual(barred.messages, ["You cannot eat here."]);
});

function inCombatAt(x, y, target = null, attacker = null) {
  return {
    getLocation: () => new Location(x, y, 0),
    getCombat: () => ({ getTarget: () => target, getAttacker: () => attacker }),
  };
}

test("anglerfish cannot over-heal while in combat in a PvP area", () => {
  assert.equal(Food._test.canOverheal(inCombatAt(3200, 3600)), true, "idle in the Wilderness");
  assert.equal(Food._test.canOverheal(inCombatAt(3200, 3600, {})), false, "fighting an NPC");
  assert.equal(Food._test.canOverheal(inCombatAt(3200, 3600, null, {})), false, "being attacked");
  assert.equal(Food._test.canOverheal(inCombatAt(3222, 3222, {})), true, "Edgeville is not a PvP area");
  assert.equal(Food._test.getAnglerfishHeal(99), 22);
});

test("anglerfish heals off the Hitpoints level levelled up to, not the health left", () => {
  const low = createPlayer({ hp: 20, maxHp: 99 });
  low.give(0, id("ANGLERFISH"));
  low.eat(0);
  assert.equal(low.hp, 42, "the level-99 heal of 22, at 20 health");

  const shallow = createPlayer({ hp: 20, maxHp: 40 });
  shallow.give(0, id("ANGLERFISH"));
  shallow.eat(0);
  assert.equal(shallow.hp, 28, "a level-40 eater gets the level-40 heal of 8");
});

test("haddock overheals by 20% of the Hitpoints level, at most 10, and not in PvP combat (Wiki: Haddock)", () => {
  assert.equal(Food._test.overhealAllowance(Food._test.foodBite(id("HADDOCK")).food.overheal, 10), 2, "level 10");
  assert.equal(Food._test.overhealAllowance(Food._test.foodBite(id("HADDOCK")).food.overheal, 14), 2, "level 14");
  assert.equal(Food._test.overhealAllowance(Food._test.foodBite(id("HADDOCK")).food.overheal, 50), 10, "level 50");
  assert.equal(Food._test.overhealAllowance(Food._test.foodBite(id("HADDOCK")).food.overheal, 99), 10, "level 99");
  assert.equal(Food._test.overhealAllowance(undefined, 99), 0, "ordinary food never overheals");

  const full = createPlayer({ hp: 99, maxHp: 99 });
  full.give(0, id("HADDOCK"));
  full.eat(0);
  assert.equal(full.hp, 109, "a full level-99 eater rises to 109");

  const boosted = createPlayer({ hp: 105, maxHp: 99 });
  boosted.give(0, id("HADDOCK"));
  boosted.eat(0);
  assert.equal(boosted.hp, 109, "an overhealed eater is brought to 109, no further");

  const low = createPlayer({ hp: 90, maxHp: 99 });
  low.give(0, id("HADDOCK"));
  low.eat(0);
  assert.equal(low.hp, 108, "the heal of 18 is not cut short of the cap");

  const shark = createPlayer({ hp: 99, maxHp: 99 });
  shark.give(0, id("SHARK"));
  shark.eat(0);
  assert.equal(shark.hp, 99, "a shark still stops at the base level");

  const fighting = createPlayer({ hp: 99, maxHp: 99, at: new Location(3200, 3600, 0) });
  fighting.getCombat = () => ({ delayAttack() {}, getTarget: () => ({}), getAttacker: () => null });
  fighting.give(0, id("HADDOCK"));
  fighting.eat(0);
  assert.equal(fighting.hp, 99, "no overheal in combat in a PvP area");
});

test("yellowfin heals 19 and restores 20% run energy (Wiki: Yellowfin)", () => {
  const player = createPlayer({ hp: 50 });
  player.give(0, id("YELLOWFIN"));
  player.eat(0);
  assert.equal(player.hp, 69);
  assert.equal(player.energy, 70, "from 50% to 70%");
  assert.deepEqual(player.messages.slice(0, 1), ["spam: You eat the yellowfin."]);
});

test("white tree fruit heals 3 and restores 5-10% run energy (Wiki: White tree fruit)", (t) => {
  for (const [roll, energy] of [[0, 55], [0.999, 60]]) {
    t.mock.method(Math, "random", () => roll);
    const player = createPlayer({ hp: 40 });
    player.give(0, id("WHITE_TREE_FRUIT"));
    player.eat(0);
    assert.equal(player.hp, 43);
    assert.equal(player.energy, energy, `roll ${roll}: from 50%`);
    t.mock.restoreAll();
  }
});

test("strange fruit restores energy and cures poison, without healing", () => {
  const player = createPlayer({ hp: 40 });
  player.give(0, id("STRANGE_FRUIT"));
  player.eat(0);
  assert.equal(player.hp, 40);
  assert.equal(player.energy, 80);
  assert.deepEqual(player.messages, ["spam: You eat the fruit. It tastes great, some of your energy is restored!"]);
});

test('quest supplies restore bounded Prayer and share stamina, with their real cache actions and scene gates', () => {
  const ration = createPlayer();
  ration.getSkillManager().decreaseCurrentLevel(core.Skill.PRAYER, 50, 0);
  ration.give(0, id('RATIONS'));
  ration.eat(0);
  assert.equal(ration.hp, 50, 'the outside scene does not consume prison supplies');
  assert.ok(ration.slots[0]);
  foodAreaAllowed = true;
  try {
    ration.eat(0);
    assert.equal(ration.hp, 65);
    assert.equal(ration.level(core.Skill.PRAYER), 25, '25% of base Prayer is added and bounded by its maximum');
    assert.equal(ration.slots[0], null);
    assert.ok(customEvents.some(event => event.name === 'potions:apply-stamina' && event.request.player === ration && event.request.energy === 20));
    const scraps = createPlayer();
    scraps.give(0, id('SCARRED_SCRAPS'));
    scraps.eat(0);
    assert.equal(scraps.hp, 65, 'Consume works through the canonical food handler');
    assert.equal(scraps.level(core.Skill.PRAYER), 60, 'full Prayer cannot be overhealed');
    for (const [item, healed] of [['MYSTERIOUS_JERKY', 22], ['SMELLY_KEBAB', 18]]) {
      const player = createPlayer();
      player.give(0, id(item));
      player.eat(0);
      assert.equal(player.hp, 50 + healed);
    }
  } finally { foodAreaAllowed = false; }
});

test("eating a Mackerel names the Mackerel, not the cod (issue #2455)", () => {
  const mackerel = DATA.foods.find((food) => food.name === "Mackerel");
  assert.equal(mackerel.message, "You eat the mackerel.");
});

test("pizza and baked potato eat lines are the recorded ones, sent as spam (rsprox)", () => {
  // rsprox.net index: "You eat half of the pineapple pizza." (recs 1751, 1827, 1000276-1000352) and
  // "You eat half of the meat pizza." (rec 1000195), then "You eat the remaining ... pizza."; the tuna,
  // chilli and mushroom potato lines (recs 1001406, 1000402, 1000241). Every eat and heal line is type=spam.
  const pizza = createPlayer({ hp: 10 });
  pizza.give(0, id("PINEAPPLE_PIZZA"));
  pizza.eat(0);
  assert.equal(pizza.slots[0].getId(), id("_1_2_PINEAPPLE_PIZZA"));
  assert.deepEqual(pizza.messages, ["spam: You eat half of the pineapple pizza.", "spam: It heals some health."]);
  const second = createPlayer({ hp: 10 });
  second.give(0, id("_1_2_PINEAPPLE_PIZZA"));
  second.eat(0);
  assert.deepEqual(second.messages, ["spam: You eat the remaining pineapple pizza.", "spam: It heals some health."]);

  const meat = createPlayer({ hp: 99 });
  meat.give(0, id("MEAT_PIZZA"));
  meat.eat(0);
  assert.deepEqual(meat.messages, ["spam: You eat half of the meat pizza."]);

  for (const [name, line] of [
    ["TUNA_POTATO", "You eat a baked potato with tuna and sweetcorn."],
    ["CHILLI_POTATO", "You eat a baked potato with chilli con carne."],
    ["MUSHROOM_POTATO", "You eat a baked potato with mushroom and onion."],
  ]) {
    const player = createPlayer({ hp: 10 });
    player.give(0, id(name));
    player.eat(0);
    assert.deepEqual(player.messages, [`spam: ${line}`, "spam: It heals some health."], name);
  }

  // The Araxyte venom sac's line is the one captured eat line sent as a game message (865 sends, all gamemessage).
  const sac = createPlayer({ hp: 50 });
  const combat = sac.getCombat();
  sac.getCombat = () => ({
    ...combat,
    getPoisonImmunityTimer: () => ({ secondsRemaining: () => 0, start() {} }),
    getHitQueue: () => ({ addPendingDamage() {} }),
  });
  sac.give(0, id("ARAXYTE_VENOM_SAC"));
  sac.eat(0);
  assert.equal(sac.messages[0], "You eat the Araxyte venom sack, It grants you immunity from venom.");
});

test("drinks eaten as food: wine, tea and four cocktails heal, apply their Wiki effects and leave the vessel", () => {
  const drink = (name, setup = () => {}) => {
    const player = createPlayer({ hp: 40 });
    setup(player);
    player.give(0, id(name));
    player.eat(0);
    return player;
  };

  const wine = drink("JUG_OF_WINE");
  assert.equal(wine.hp, 51, "Jug of wine heals 11 (Wiki: Jug of wine)");
  assert.equal(wine.level(core.Skill.ATTACK), 58, "and lowers Attack by 2");
  assert.equal(wine.slots[0].getId(), id("JUG"));

  const half = drink("HALF_FULL_WINE_JUG");
  assert.equal(half.hp, 47, "Half full wine jug heals 7 (Wiki: Half full wine jug)");
  assert.equal(half.level(core.Skill.ATTACK), 58);
  assert.equal(half.slots[0].getId(), id("JUG"));

  for (const tea of ["CUP_OF_TEA", "CUP_OF_TEA_2"]) {
    const cup = drink(tea);
    assert.equal(cup.hp, 43, "a cup of tea heals 3 (Wiki: Cup of tea)");
    assert.equal(cup.level(core.Skill.ATTACK), 63, "and boosts Attack by 2 + 2% (3 from level 50)");
    assert.equal(cup.slots[0].getId(), id("EMPTY_CUP"));
    // rsprox 237/01104.txt tick 1286: "You drink the tea." as type=spam, and the exclamation as [say].
    assert.deepEqual(cup.said, ["Aaah, nothing like a nice cuppa tea!"]);
    assert.deepEqual(cup.messages, ["spam: You drink the tea."]);
  }
  assert.equal(drink("CUP_OF_TEA_4").level(core.Skill.ATTACK), 60, "tea with an Empty option is another tea, without the boost");

  // Wiki (Fruit blast, Pineapple punch, Premade fr' blast, Premade p' punch): each heals 9 and leaves a
  // cocktail glass. rsprox captures: fruit blast one spam line (Bandit-HaxUnit's local
  // rsprox recording 20261111T225402-5ab63b4 (revision 242) tick 37), pineapple punch a second,
  // "You feel slightly reinvigorated." (rsprox 948 tick 18256, at full health).
  const great = "spam: You drink the cocktail. It tastes great.";
  const reinvigorated = "spam: You feel slightly reinvigorated.";
  for (const [name, lines] of [
    ["FRUIT_BLAST", [great]], ["PREMADE_FR_BLAST", [great]],
    ["PINEAPPLE_PUNCH", [great, reinvigorated]], ["PREMADE_P_PUNCH", [great, reinvigorated]],
  ]) {
    const cocktail = drink(name);
    assert.equal(cocktail.hp, 49, `${name} heals 9 (Wiki)`);
    assert.equal(cocktail.slots[0].getId(), id("COCKTAIL_GLASS"));
    assert.deepEqual(cocktail.messages, lines, name);

    const full = createPlayer({ hp: 99 });
    full.give(0, id(name));
    full.eat(0);
    assert.deepEqual(full.messages, lines, `${name} at full health sends the same lines`);
  }
});

test("a wine lowers Attack from 1 to 0, a food's own drain stops at 1 (rsprox 227/910392 t692)", () => {
  const from1 = (name, skill) => {
    const player = createPlayer({ hp: 40 });
    player.getSkillManager().decreaseCurrentLevel(skill, 59, 1);
    player.give(0, id(name));
    player.eat(0);
    return player.level(skill);
  };
  assert.deepEqual(["JUG_OF_WINE", "HALF_FULL_WINE_JUG", "BOTTLE_OF_WINE"].map((wine) => from1(wine, core.Skill.ATTACK)), [0, 0, 0]);
  assert.equal(from1("JANGERBERRIES", core.Skill.DEFENCE), 1);
});

test("jug of wine: the dizzy line says whether it healed (rsprox recs 1000216, 1000155, 1000359)", () => {
  // The half full jug follows the full one (ours: no recording drinks it).
  for (const name of ["JUG_OF_WINE", "HALF_FULL_WINE_JUG"]) {
    const drunk = (hp) => {
      const player = createPlayer({ hp });
      player.give(0, id(name));
      player.eat(0);
      return player;
    };
    const healed = ["spam: You drink the wine.", "spam: It makes you feel a bit dizzy, but it heals some health."];
    assert.deepEqual(drunk(40).messages, healed, `${name} below full Hitpoints (rec 1000216 tick 2020)`);
    assert.deepEqual(drunk(98).messages, healed, `${name} healing a single Hitpoint`);
    const full = drunk(99);
    assert.deepEqual(full.messages, ["spam: You drink the wine.", "spam: It makes you feel a bit dizzy."],
      `${name} at full Hitpoints (rec 1000216 tick 2032)`);
    assert.equal(full.level(core.Skill.ATTACK), 58, "Attack is lowered either way");
  }
});

test("drinks leave tracking_food_eaten alone, food raises it (rsprox recs 948, 1104, 1000216, 1002587)", () => {
  const drinks = [...Food.foodItemIds()]
    .filter((itemId) => Food.foodBite(itemId).food.option === "Drink" && core.CacheDefinitions.getItem(itemId).inventoryActions.includes("Drink"));
  for (const name of ["JUG_OF_WINE", "HALF_FULL_WINE_JUG", "BOTTLE_OF_WINE", "CUP_OF_TEA", "FRUIT_BLAST", "PINEAPPLE_PUNCH"]) {
    assert.ok(drinks.includes(id(name)), name);
  }
  for (const itemId of drinks) {
    const player = createPlayer({ hp: 40 });
    player.give(0, itemId);
    // Damiana tea's Drink is not its first option.
    eat({ player, itemId, slot: 0, clickType: core.CacheDefinitions.getItem(itemId).inventoryActions.indexOf("Drink") + 1, item: player.slots[0] });
    assert.ok(player.messages.length > 0, `${itemId} is drunk`);
    assert.equal(player.varps.has(4518), false, `${itemId} is not counted`);
  }
  const eater = createPlayer({ hp: 40 });
  eater.give(0, id("SHARK"));
  eater.eat(0);
  assert.equal(eater.varps.get(4518), 1);
});

test("a cocktail's glass goes to the first free slot, not the drink's (rsprox captures)", () => {
  // Bandit-HaxUnit's local rsprox recording 20261111T225402-5ab63b4 (revision 242) tick 37: the fruit blast in
  // slot 14 empties it and the glass fills slot 8, the first free one. rsprox 948 tick 18256: the punch's
  // slot 11 was the first free once drunk, and the glass is there. Beer glasses stay put (mind bomb slot 12, tick 9).
  for (const name of ["FRUIT_BLAST", "PINEAPPLE_PUNCH", "PREMADE_FR_BLAST", "PREMADE_P_PUNCH"]) {
    const player = createPlayer({ hp: 40 });
    for (let slot = 0; slot < 8; slot++) player.give(slot, id("COINS"));
    player.give(14, id(name));
    player.eat(14);
    assert.equal(player.slots[8]?.getId(), id("COCKTAIL_GLASS"), `${name}: the glass fills slot 8`);
    assert.equal(player.slots[14], null, `${name}: the drink's slot is left empty`);

    const packed = createPlayer({ hp: 40 });
    for (let slot = 0; slot < 14; slot++) packed.give(slot, id("COINS"));
    packed.give(14, id(name));
    packed.eat(14);
    assert.equal(packed.slots[14]?.getId(), id("COCKTAIL_GLASS"), `${name}: no earlier free slot keeps it in place`);
  }

  const wine = createPlayer({ hp: 40 });
  wine.give(5, id("JUG_OF_WINE"));
  wine.eat(5);
  assert.equal(wine.slots[5]?.getId(), id("JUG"), "other vessels stay in the drink's slot");
  assert.equal(wine.slots[0], null);
});

test("food:container answers a food's leftover dish, and nothing for food that leaves none", () => {
  const answer = (itemId) => {
    const request = { itemId, container: null };
    customHandlers.get("food:container")(request);
    return request.container;
  };
  // Nature Spirit's ghasts rot a whole pie to its dish (rsprox NatureSpirit ticks 285, 632).
  assert.equal(answer(id("MEAT_PIE")), id("PIE_DISH"));
  assert.equal(answer(id("APPLE_PIE")), id("PIE_DISH"));
  assert.equal(answer(id("TUNA")), null);
});

test("the corrupted shark heals 20 and stays in its slot (Wiki)", () => {
  const player = createPlayer({ hp: 50 });
  player.give(3, 31174);
  eat({ player, itemId: 31174, slot: 3, clickType: 2, item: player.slots[3] }); // the cache's Eat is op2
  assert.equal(player.hp, 70);
  assert.equal(player.slots[3]?.getId(), 31174);
  assert.deepEqual(player.messages, ["spam: You bite a chunk out of the corrupted shark, but it quickly regrows.", "spam: It heals some health."]);
});

test("spit roasts, cooked chompy and oomlie wrap: the recorded eat lines (rev 243)", () => {
  for (const [name, healed, lines] of [
    ["COOKED_CHOMPY", 10, ["spam: You eat the cooked chompy; it tastes kind of slimy."]],
    ["COOKED_OOMLIE_WRAP", 14, ["spam: You eat the wrapped oomlie meat; it tastes very gamy."]],
    ["ROAST_RABBIT", 7, ["spam: You eat the roasted rabbit.", "spam: It heals some health."]],
    ["ROAST_BIRD_MEAT", 6, ["spam: You eat the roasted bird.", "spam: It heals some health."]],
    ["ROAST_BEAST_MEAT", 8, ["spam: You eat the roasted beast meat.", "spam: It heals some health."]],
  ]) {
    const player = createPlayer({ hp: 50 });
    player.give(0, id(name));
    player.eat(0);
    assert.deepEqual(player.messages, lines, name);
    assert.equal(player.hp, 50 + healed, name);
  }
});

test("Wiki eat lines: monkey bar, monkey nuts and banana stew are game lines with no heal line; red banana, Tchiki nuts, stuffed snake", () => {
  // Wiki (Monkey bar, Monkey nuts, Banana stew): "Unlike most other food, eating a monkey bar results in a message
  // You eat the monkey bar. even if the game messages are filtered. The message is the same regardless of whether
  // it heals any health."
  for (const [name, line, heal] of [
    ["MONKEY_BAR", "You eat the monkey bar.", 5],
    ["MONKEY_NUTS", "You eat the monkey nuts.", 4],
    ["BANANA_STEW", "You eat the banana stew.", 11],
  ]) {
    const hurt = createPlayer();
    hurt.give(0, id(name));
    hurt.eat(0);
    assert.equal(hurt.hp, 50 + heal, `${name} heals ${heal}`);
    assert.deepEqual(hurt.messages, [line], `${name}: one game line, no heal line`);

    const full = createPlayer({ hp: 99 });
    full.give(0, id(name));
    full.eat(0);
    assert.deepEqual(full.messages, [line], `${name} at full health sends the same line`);
  }
  assert.equal(createPlayerEating("BANANA_STEW").slots[0].getId(), id("BOWL"), "banana stew leaves its bowl");

  // Wiki (Red banana, Tchiki monkey nuts, Stuffed snake): the quoted eat messages.
  for (const [name, line, hp] of [
    ["RED_BANANA", "You eat the red banana. It's tastier than your average banana.", 55],
    ["TCHIKI_MONKEY_NUTS", "You eat the Tchiki monkey nuts. They taste nutty.", 55],
    ["STUFFED_SNAKE", "You eat the stuffed snake—it's quite a meal! It tastes like chicken.", 70],
  ]) {
    const player = createPlayerEating(name);
    assert.equal(player.hp, hp, name);
    assert.deepEqual(player.messages, [`spam: ${line}`, "spam: It heals some health."], name);
  }
});

test("kebabs at full Hitpoints: no some-health line; the Varlamorian kebab doesn't seem to do a lot (Wiki)", () => {
  // Wiki (Kebab): "It heals some health." "Message does not appear if you eat at full Hitpoints."
  const kebab = Food._test.foodBite(id("KEBAB")).food;
  assert.deepEqual(Food._test.applyFood(createPlayer({ hp: 99 }), kebab, () => 0.5), []);
  assert.deepEqual(Food._test.applyFood(createPlayer({ hp: 98 }), kebab, () => 0.5), ["It heals some health."],
    "a bite that heals anything keeps its line");
  assert.deepEqual(Food._test.applyFood(createPlayer({ hp: 99 }), kebab, () => 0.1), ["That was a good kebab. You feel a lot better."],
    "the Wiki notes nothing for the good outcome");

  // Wiki (Varlamorian kebab): weights ~3/8/20/1 of 32; "You eat the kebab."; the good and some-health
  // lines are "instead "It doesn't seem to do a lot." if you eat at full Hitpoints".
  const { food } = Food._test.foodBite(id("VARLAMORIAN_KEBAB"));
  assert.deepEqual(food.outcomes.map((outcome) => outcome.weight), [3, 8, 20, 1]);
  const full = (roll) => Food._test.applyFood(createPlayer({ hp: 99 }), food, () => roll);
  assert.deepEqual(full(0), ["Wow, that was an amazing kebab! You feel really invigorated."]);
  assert.deepEqual(full(0.2), ["It doesn't seem to do a lot."], "good outcome at full Hitpoints");
  assert.deepEqual(full(0.5), ["It doesn't seem to do a lot."], "some-health outcome at full Hitpoints");
  assert.deepEqual(full(0.99), ["It doesn't seem to do a lot."]);
  const hungry = createPlayer();
  assert.deepEqual(Food._test.applyFood(hungry, food, () => 0.2), ["That was a good kebab. You feel a lot better."]);
  assert.equal(hungry.hp, 50 + 6 + 13, "6 + 14% of 99");

  const eaten = createPlayerEating("VARLAMORIAN_KEBAB");
  assert.equal(eaten.messages[0], "spam: You eat the kebab.");
});

test("Papaya fruit restores 5% run energy; Ugthanki kebab says Yum! only when it heals, and the bad one rarely heals (Wiki)", (t) => {
  // Wiki (Papaya fruit): "They restore 8 Hitpoints and 5% run energy when eaten."
  const papaya = createPlayerEating("PAPAYA_FRUIT");
  assert.equal(papaya.hp, 58);
  assert.equal(papaya.energy, 55);

  // Wiki (Ugthanki kebab): "The player will exclaim Yum! in contentment if any hitpoints were restored when eaten."
  const hungry = createPlayerEating("UGTHANKI_KEBAB_3");
  assert.equal(hungry.hp, 69);
  assert.deepEqual(hungry.said, ["Yum!"]);
  assert.deepEqual(hungry.messages, ["spam: You eat the ugthanki kebab.", "spam: It heals some health."]);

  const full = createPlayerEating("UGTHANKI_KEBAB_3", { hp: 99 });
  assert.deepEqual(full.said, [], "no Yum! when nothing was restored");
  assert.deepEqual(full.messages, ["spam: You eat the ugthanki kebab."]);

  // 1883 is the bad kebab (Wiki: Ugthanki kebab (bad)), which shares the name; the Wiki gives it no "Yum!".
  // It "will usually heal nothing when eaten, but sometimes heals for 9"; ours is three in four and one in four.
  for (const [roll, hp, lines] of [[0, 50, []], [0.74, 50, []], [0.76, 59, ["spam: It heals some health."]], [0.999, 59, ["spam: It heals some health."]]]) {
    t.mock.method(Math, "random", () => roll);
    const bad = createPlayerEating("UGTHANKI_KEBAB");
    t.mock.restoreAll();
    assert.equal(bad.hp, hp, `roll ${roll}`);
    assert.deepEqual(bad.said, [], "the bad kebab says nothing");
    assert.deepEqual(bad.messages, ["spam: You eat the ugthanki kebab.", ...lines]);
  }
});

function createPlayerEating(name, options) {
  const player = createPlayer(options);
  player.give(0, id(name));
  player.eat(0);
  return player;
}
