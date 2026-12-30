// Run after `yarn build`: node --test tests/impetuous-impulses.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { PluginManager } = require("../dist/plugins/PluginManager");
const { ItemIds } = require("../dist/util/IdEnums");

const plugin = require("../plugins/minigames/ImpetuousImpulses.plugin");
const core = PluginManager.getCoreApi();
const { Skill, Location } = core;
plugin._test.init({ core });

const FIELD = new Location(2427, 4446, 0);
const WHEAT = { getLocation: () => new Location(2566, 4300, 0) };
const PORTAL_DEFINITION = { getInteractions: () => ["Exit", "Investigate", null, null, null] };

function sequence(...values) {
  let index = 0;
  return () => values[index++];
}

function player({ hunter = 17, boost = 0, strength = 1, items = {} } = {}) {
  const attributes = new Map();
  const inventory = new Map(Object.entries(items).map(([id, amount]) => [Number(id), amount]));
  const p = {
    messages: [], moved: [], xp: 0, attributes, location: new Location(2565, 4300, 0),
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getEquipment: () => ({ getItems: () => [] }),
    getBanks: () => [],
    getInventory: () => ({
      getItems: () => [...inventory].map(([id, amount]) => new core.Item(id, amount)),
      refreshItems() {},
      deleteAtSlot: (slot, amount) => { const [id, held] = [...inventory][slot]; inventory.set(id, held - amount); },
      getAmount: (id) => inventory.get(id) ?? 0,
      contains: (id) => (inventory.get(id) ?? 0) > 0,
      containsNumber: (id) => (inventory.get(id) ?? 0) > 0,
      getFreeSlots: () => 28 - [...inventory.values()].reduce((sum, amount) => sum + amount, 0),
      capacity: () => 28,
      adds: (id, amount) => inventory.set(id, (inventory.get(id) ?? 0) + amount),
      deleteNumber: (id, amount) => inventory.set(id, (inventory.get(id) ?? 0) - amount),
    }),
    getSkillManager: () => ({
      getMaxLevel: (skill) => (skill === Skill.HUNTER ? hunter : 99),
      getCurrentLevel: (skill) => (skill === Skill.HUNTER ? hunter + boost : skill === Skill.STRENGTH ? strength : 99),
      addExperiences: (_, amount) => { p.xp += amount; },
      addExperience: (skill, amount) => { if (skill === Skill.STRENGTH) p.xp += amount; },
    }),
    sendMessage: (message) => p.messages.push(message),
    getLocation: () => p.location,
    moveTo: (destination) => { p.moved.push(destination); p.location = destination; },
    setLocation: (destination) => { p.location = destination; },
    animations: [], graphics: [], steps: [], blocked: false,
    performAnimation: (animation) => p.animations.push(animation.getId()),
    performGraphic: (graphic) => p.graphics.push(graphic.getId()),
    setPositionToFace: (location) => { p.faced = location; },
    getHitpoints: () => 99,
    isRegistered: () => true,
    getForceMovement: () => p.slide ?? null,
    setForceMovement: (slide) => { p.slide = slide; if (slide) p.slides.push(slide); },
    slides: [],
    getMovementQueue: () => {
      const queue = {
        isMovementBlocked: () => p.blocked,
        setBlockMovement: (blocked) => { p.blocked = blocked; return queue; },
        reset: () => queue,
        stepWhileHeld: (dx, dy) => { p.steps.push([dx, dy]); p.location = p.location.transform(dx, dy); return true; },
      };
      return queue;
    },
    varbits: new Map(),
    packets: [],
    getPacketSender() {
      const sender = new Proxy({}, {
        get: (_target, name) => (...args) => {
          if (name === "sendTypedMessage") p.messages.push(args[1]);
          p.packets.push([name, ...args]);
          if (name === "sendVarbit") p.varbits.set(args[0], args[1]);
          return sender;
        },
      });
      return sender;
    },
  };
  return p;
}

/** Collects the tasks a test submits, so it can tick them itself. */
function captureTasks(t) {
  const tasks = [];
  t.mock.method(core.TaskManager, "submit", (task) => tasks.push(task));
  return tasks;
}

const WHEAT_SEQUENCES = {
  ii_human_walk_thru_wheat_fast: 6593, ii_human_walk_thru_wheat_mid_speed: 6594, ii_human_walk_thru_wheat_slowly: 6595,
};
/** Ticks a push's task until it lets the player go; returns how many ticks that took. */
function runPush(task, p) {
  let ticks = 0;
  while (plugin._test.pushes.has(p) && ticks < 50) { task.execute(); ticks++; }
  return ticks;
}
/** Mocks the tasks and sequence names once for a test; the returned push gives the task holding its player. */
function pusher(t) {
  const tasks = captureTasks(t);
  t.mock.method(core.CacheDefinitions, "getSeqId", (name) => WHEAT_SEQUENCES[name] ?? null);
  return (p, random) => {
    assert.equal(plugin._test.pushThrough({ player: p, object: WHEAT, random }), true);
    return tasks.at(-1);
  };
}

test("Hunter 17 gates the crop circle and cannot be boosted into it", (t) => {
  captureTasks(t);
  const weak = player({ hunter: 16, boost: 5 });
  assert.equal(plugin._test.enterCropCircle({ player: weak, object: { getLocation: () => FIELD } }), true);
  assert.match(weak.messages.at(-1), /Hunter level of 17/);
  assert.equal(weak.getAttribute(plugin._test.ENTRY_ATTRIBUTE), undefined);

  const strong = player();
  assert.equal(plugin._test.enterCropCircle({ player: strong, object: { getLocation: () => FIELD.clone() } }), true);
  assert.deepEqual(strong.getAttribute(plugin._test.ENTRY_ATTRIBUTE), [2427, 4446, 0]);
});

test("entering walks onto the circle, draws the player up and lands them in Puro-Puro", (t) => {
  const tasks = captureTasks(t);
  t.mock.method(core.CacheDefinitions, "getSeqId", (name) => (name === "ii_human_teleport" ? 6601 : null));
  t.mock.method(core.CacheDefinitions, "getSpotanimId", (name) => (name === "ii_portal_spotanim" ? 1118 : null));
  const sounds = [];
  t.mock.method(core.Sounds, "playAreaSound", (sound) => sounds.push(sound));
  const entered = [];
  t.mock.method(core.PluginManager, "emitCustomEvent", (name, payload) => { if (name === "impetuous-impulses:entered") entered.push(payload); });
  const p = player();
  p.location = new Location(2426, 4446, 0);
  plugin._test.enterCropCircle({ player: p, object: { getLocation: () => FIELD.clone() } });
  assert.equal(p.blocked, true);
  assert.deepEqual(p.faced, FIELD);

  const [task] = tasks;
  const seen = [];
  for (let tick = 1; tick <= 12; tick++) {
    const before = [p.steps.length, p.animations.length, p.moved.length, sounds.length];
    task.execute();
    if (sounds.length > before[3]) seen.push([tick, "sound"]);
    if (p.steps.length > before[0]) seen.push([tick, "step"]);
    if (p.animations.length > before[1]) seen.push([tick, "portal"]);
    if (p.moved.length > before[2]) seen.push([tick, "arrive"]);
  }
  // rsprox database 1104 and seven more: the step, the portal two ticks later, the landing eleven after it.
  assert.deepEqual(seen, [[1, "step"], [3, "sound"], [3, "portal"], [12, "arrive"]]);
  assert.deepEqual(sounds, [{ soundId: 3727, x: 2427, y: 4446, level: 0, radius: 10 }]);
  assert.deepEqual(p.steps, [[1, 0]]);
  assert.deepEqual([p.animations, p.graphics], [[6601], [1118]]);
  assert.deepEqual([p.moved[0].getX(), p.moved[0].getY(), p.moved[0].getZ()], [2591, 4319, 0]);
  assert.equal(p.blocked, false);
  // The league's "Enter Puro-Puro from Gielinor" excludes the Zanaris circle: it is announced as not mainland.
  assert.deepEqual(entered, [{ player: p, mainland: false }]);
});

test("a crop circle in Gielinor, unlike Zanaris's, is announced as mainland", (t) => {
  const tasks = captureTasks(t);
  t.mock.method(core.CacheDefinitions, "getSeqId", () => 1);
  t.mock.method(core.CacheDefinitions, "getSpotanimId", () => 1);
  t.mock.method(core.Sounds, "playAreaSound", () => {});
  const entered = [];
  t.mock.method(core.PluginManager, "emitCustomEvent", (name, payload) => { if (name === "impetuous-impulses:entered") entered.push(payload); });
  const p = player();
  const circle = new Location(3000, 3000, 0);
  p.location = circle.clone();
  plugin._test.enterCropCircle({ player: p, object: { getLocation: () => circle } });
  for (let tick = 1; tick <= 12; tick++) tasks[0].execute();
  assert.deepEqual(entered, [{ player: p, mainland: true }]);
});

test("being moved away cancels the entry and frees the player", (t) => {
  const tasks = captureTasks(t);
  const p = player();
  p.location = new Location(2426, 4446, 0);
  plugin._test.enterCropCircle({ player: p, object: { getLocation: () => FIELD.clone() } });
  p.location = new Location(3222, 3218, 0);
  tasks[0].execute();
  assert.equal(p.blocked, false);
  assert.deepEqual([p.steps, p.moved], [[], []]);
});

test("the exit portal returns to the remembered field; otherwise the Zanaris one", (t) => {
  const tasks = captureTasks(t);
  t.mock.method(core.Sounds, "playAreaSound", () => {});
  t.mock.method(core.CacheDefinitions, "getSeqId", () => 6601);
  t.mock.method(core.CacheDefinitions, "getSpotanimId", () => 1118);
  const defaulted = player();
  plugin._test.moveToField(defaulted);
  assert.deepEqual([defaulted.moved[0].getX(), defaulted.moved[0].getY(), defaulted.moved[0].getZ()], [2427, 4446, 0]);

  const p = player();
  p.setAttribute(plugin._test.ENTRY_ATTRIBUTE, [3000, 3200, 0]);
  assert.equal(plugin._test.portalOption({ player: p, object: { getLocation: () => p.location }, definition: PORTAL_DEFINITION, clickType: 1 }), true);
  for (let i = 0; i < 10; i++) tasks[0].execute();
  assert.deepEqual([p.moved[0].getX(), p.moved[0].getY(), p.moved[0].getZ()], [3000, 3200, 0]);
  assert.equal(plugin._test.portalOption({ player: p, definition: PORTAL_DEFINITION, clickType: 2 }), true);
  assert.match(p.messages.at(-1), /crop circle/);
});

test("wheat chances interpolate and fast is rolled before medium", () => {
  assert.equal(plugin._test.fastChance(1), 0);
  assert.ok(Math.abs(plugin._test.fastChance(99) - 0.39) < 1e-9);
  assert.ok(Math.abs(plugin._test.mediumChance(1) - 0.04) < 1e-9);
  assert.equal(plugin._test.mediumChance(99), 1);

  assert.equal(plugin._test.rollTier(50, sequence(0.1, 0.9)), plugin._test.TIERS[0]);
  assert.equal(plugin._test.rollTier(50, sequence(0.3, 0.3)), plugin._test.TIERS[1]);
  assert.equal(plugin._test.rollTier(50, sequence(0.9, 0.9)), plugin._test.TIERS[2]);
});

test("a push lands two tiles on at once and slides there for the tier's ticks", (t) => {
  // rsprox database 1104 and 25 more: 6593 over 150 client cycles, 6594 over 210, 6595 over 270.
  const startPush = pusher(t);
  // Slow can't be rolled at 99: the medium roll is certain there.
  const tiers = [[99, sequence(0, 0), 6593, 5, /most efficient/], [99, sequence(0.99, 0), 6594, 7, /wheat\.$/],
    [1, sequence(0.99, 0.99), 6595, 9, /hard work/]];
  for (const [strength, random, animation, ticks, message] of tiers) {
    const p = player({ strength });
    p.location = new Location(2565, 4300, 0);
    const task = startPush(p, random);
    assert.match(p.messages.at(-1), message);
    assert.deepEqual([p.location.getX(), p.location.getY(), p.location.getZ()], [2567, 4300, 0], "moved as the push starts");
    assert.deepEqual(p.animations, [animation]);
    const [slide] = p.slides;
    assert.deepEqual([slide.getStart().getX(), slide.getEnd().getX(), slide.getEnd().getY()], [2565, 2, 0]);
    assert.deepEqual([slide.getSpeed(), slide.getReverseSpeed(), slide.getDirection()], [0, ticks * 30, 1], "east");
    assert.equal(p.blocked, true);
    assert.equal(plugin._test.pushThrough({ player: p, object: WHEAT, random: () => 0 }), true);
    assert.equal(p.slides.length, 1, "a second click mid-push does nothing");

    assert.equal(runPush(task, p), ticks);
    assert.deepEqual(p.animations, [animation, -1], "the animation is cleared when the slide ends");
    assert.equal(p.blocked, false);
    assert.equal(p.getForceMovement(), null);
    assert.equal(plugin._test.pushes.has(p), false);
    assert.equal(p.xp, 0);
  }
});

test("leaving Puro-Puro or being moved mid-push frees the player", (t) => {
  const startPush = pusher(t);
  const leaving = player();
  startPush(leaving, () => 0.99);
  plugin._test.cancel(leaving);
  assert.equal(leaving.blocked, false);
  assert.equal(plugin._test.pushes.has(leaving), false);

  const teleported = player();
  const task = startPush(teleported, () => 0.99);
  teleported.location = new Location(3222, 3218, 0);
  assert.equal(runPush(task, teleported), 1);
  assert.equal(teleported.blocked, false);
  assert.equal(teleported.animations.length, 1, "the teleport's own animation is left alone");
});

test("Elnock's toggle awards the tier's Strength XP once on, and nothing while off", (t) => {
  const startPush = pusher(t);
  // Opted out by default since 1 March 2023: a fast push still moves the player, it just pays nothing.
  const off = player({ strength: 99 });
  assert.equal(plugin._test.xpEnabled(off), false);
  startPush(off, sequence(0, 0));
  assert.equal(off.moved.length, 1, "the push still happens with XP off");
  assert.equal(off.xp, 0, "off by default, as since 1 March 2023");
  plugin._test.cancel(off);

  for (const [strength, random, xp, label] of [[99, sequence(0, 0), 4, "fast"], [99, sequence(0.99, 0), 2, "medium"],
    [1, sequence(0.99, 0.99), 0, "slow"]]) {
    const p = player({ strength });
    plugin._test.setXpEnabled(p, true);
    startPush(p, random);
    // The captures send the XP with the push, not at the end of it.
    assert.equal(p.xp, xp, `a ${label} push is ${xp} XP`);
    plugin._test.cancel(p);
  }
});

test("the wheat branch asks the question that matches the current toggle", () => {
  const { wheatCondition, ELNOCK_NPC_ID, WHEAT_ON_CONDITION, WHEAT_OFF_CONDITION } = plugin._test.elnock;
  const p = player();

  // Off by default, so he offers to turn it on.
  assert.equal(wheatCondition({ player: p, npcId: ELNOCK_NPC_ID, stepId: WHEAT_ON_CONDITION }), false);
  assert.equal(wheatCondition({ player: p, npcId: ELNOCK_NPC_ID, stepId: WHEAT_OFF_CONDITION }), true);

  plugin._test.setXpEnabled(p, true);
  assert.equal(wheatCondition({ player: p, npcId: ELNOCK_NPC_ID, stepId: WHEAT_ON_CONDITION }), true);
  assert.equal(wheatCondition({ player: p, npcId: ELNOCK_NPC_ID, stepId: WHEAT_OFF_CONDITION }), false);

  assert.equal(wheatCondition({ player: p, npcId: 1, stepId: WHEAT_ON_CONDITION }), null, "another NPC is left alone");
  assert.equal(wheatCondition({ player: p, npcId: ELNOCK_NPC_ID, stepId: "not-a-step" }), null);

  // The ids are the export's: his menu's wheat answer and the shared wheat branch carry the same two.
  const el = require("../data/definitions/npc-dialogues.json")["Elnock Inquisitor"];
  const ids = (node) => JSON.stringify(node).match(/"id":"(RLcgCm|i24PKa)"/g) ?? [];
  assert.equal(ids(el.variants[plugin._test.elnock.AFTER_LEARNING]).length, 2);
  assert.equal(ids(el.branches["jump-8cde8726abc3899c"]).length, 2);
});

test("Elnock plays the \"before learning\" transcript until he has taught the player", () => {
  const { variant, onChoice, taught, ELNOCK_NPC_ID, BEFORE_LEARNING, AFTER_LEARNING } = plugin._test.elnock;
  const p = player();

  assert.equal(variant({ player: p, npcId: ELNOCK_NPC_ID }), BEFORE_LEARNING);
  assert.equal(variant({ player: p, npcId: 1 }), null, "another NPC is left alone");

  // Asking how to catch them is what moves him on; the wheat branch only exists in the later text.
  onChoice({ player: p, npcId: ELNOCK_NPC_ID, option: "So what are these implings?" });
  assert.equal(taught(p), false, "an unrelated choice teaches nothing");
  assert.equal(variant({ player: p, npcId: ELNOCK_NPC_ID }), BEFORE_LEARNING);

  onChoice({ player: p, npcId: ELNOCK_NPC_ID, option: "Can I catch these implings then?" });
  assert.equal(taught(p), true);
  assert.equal(variant({ player: p, npcId: ELNOCK_NPC_ID }), AFTER_LEARNING);
});

test("the wheat question is on his later menu only, as the Wiki transcript has it", () => {
  const el = require("../data/definitions/npc-dialogues.json")["Elnock Inquisitor"];
  const { BEFORE_LEARNING, AFTER_LEARNING } = plugin._test.elnock;
  const hasWheat = (name) => JSON.stringify(el.variants[name]).includes("Can you tell me about the wheat?");

  assert.equal(el.default, BEFORE_LEARNING, "his default transcript is the pre-learning one");
  assert.equal(hasWheat(BEFORE_LEARNING), false, "the Wiki's first menu has no wheat question (osrsreboxed-db#221)");
  assert.equal(hasWheat(AFTER_LEARNING), true);
});

test("his spare equipment answer is the Wiki's: two conditions, the hand-over after his lines", () => {
  const el = require("../data/definitions/npc-dialogues.json")["Elnock Inquisitor"];
  const { BEFORE_LEARNING, AFTER_LEARNING, KIT_CONDITION, KIT_CLAIMED_CONDITION, KIT_STEP } = plugin._test.elnock;
  const opening = el.variants[BEFORE_LEARNING].find((step) => step.type === "choice");
  const catching = opening.options.find((option) => option.text === "Can I catch these implings then?");
  assert.deepEqual(catching.steps.at(-1), { type: "jump", reference: "other", id: "kCxvOd" },
    "the Wiki's {{tact|other}}: his first menu again; the later transcript plays from the next Talk-to");

  // The conditions and hand-over step the plugin answers are the ones the export carries.
  const menu = el.variants[AFTER_LEARNING].find((step) => step.type === "choice" && step.options.length > 2);
  const remind = menu.options.find((option) => option.text === "Can you remind me how to catch implings again?");
  const spare = remind.steps.at(-1).options.find((option) => option.text === "Do you have some spare equipment I can use?");
  const conditions = spare.steps.filter((step) => step.type === "condition");
  assert.deepEqual(conditions.map((step) => step.id), [KIT_CONDITION, KIT_CLAIMED_CONDITION]);
  assert.deepEqual(conditions.map((step) => step.text), ["If the player has not received free equipment from Elnock before:",
    "If the player has already received free equipment from Elnock before:"]);
  assert.equal(conditions[0].steps.at(-1).id, KIT_STEP);
  assert.ok(!JSON.stringify(el).includes("does not have enough inventory space"), "no full-inventory branch on the Wiki");
});

test("Talk-to is left to his transcript", () => {
  const actions = {};
  const noop = () => {};
  const api = new Proxy({ core, onNpcInteraction: (name, handlers) => Object.assign(actions, handlers) },
    { get: (target, key) => target[key] ?? noop });
  require("../plugins/minigames/impetuousimpulses/Elnock.ImpetuousImpulses")(api);
  assert.deepEqual(Object.keys(actions), ["Trade"]);
});

test("his spare equipment answer follows the claim", () => {
  const { kitCondition, ELNOCK_NPC_ID, KIT_CONDITION, KIT_CLAIMED_CONDITION } = plugin._test.elnock;
  const answers = (p) => [KIT_CLAIMED_CONDITION, KIT_CONDITION]
    .map((stepId) => kitCondition({ player: p, npcId: ELNOCK_NPC_ID, stepId }));

  assert.deepEqual(answers(player()), [false, true]);
  assert.deepEqual(answers(player({ items: { [ItemIds.BABY_IMPLING_JAR]: 25 } })), [false, true], "free space is not a transcript condition");
  const claimed = player();
  plugin._test.gift(claimed);
  // The export plays the hand-over, then evaluates "already received": in that conversation it stays false.
  assert.deepEqual(answers(claimed), [false, false], "no \"already given\" right after the hand-over");
  assert.deepEqual(answers(claimed), [true, false], "asked again, it was already given");
  const later = player();
  plugin._test.gift(later);
  plugin._test.elnock.variant({ player: later, npcId: ELNOCK_NPC_ID });
  assert.deepEqual(answers(later), [true, false], "a new Talk-to answers from the claim");
  assert.equal(kitCondition({ player: player(), npcId: 1, stepId: KIT_CONDITION }), null, "another NPC is left alone");
});

test("the hand-over step gives the kit once, with no game message", () => {
  const { dialogueAction, ELNOCK_NPC_ID, KIT_STEP } = plugin._test.elnock;
  const p = player();
  const event = { player: p, npcId: ELNOCK_NPC_ID, stepId: KIT_STEP };
  dialogueAction(event);
  dialogueAction({ ...event, handled: false });
  assert.equal(event.handled, true);
  assert.equal(p.getInventory().getAmount(ItemIds.INSECT_NET), 1);
  assert.equal(p.getInventory().getAmount(ItemIds.IMPLING_JAR), 7);
  assert.equal(p.getInventory().getAmount(ItemIds.IMPLING_SCROLL), 1, "the Wiki pages' kit includes the impling scroll");
  assert.deepEqual(p.messages, []);
});

test("his scroll option answers from the inventory alone, claimed or not", () => {
  const { scrollCondition, ELNOCK_NPC_ID, NO_SCROLL_CONDITION, HAS_SCROLL_CONDITION } = plugin._test.elnock;
  const answers = (p) => [NO_SCROLL_CONDITION, HAS_SCROLL_CONDITION]
    .map((stepId) => scrollCondition({ player: p, npcId: ELNOCK_NPC_ID, stepId }));
  const claimedWithout = player();
  claimedWithout.setAttribute(plugin._test.GIFT_ATTRIBUTE, true);
  assert.deepEqual(answers(player()), [true, false], "no scroll: he gives one");
  assert.deepEqual(answers(claimedWithout), [true, false], "a claimed player who lost theirs gets a replacement");
  assert.deepEqual(answers(player({ items: { [core.ItemIdentifiers.IMPLING_SCROLL]: 1 } })), [false, true], "one carried: refused");
  assert.equal(scrollCondition({ player: player(), npcId: 1, stepId: NO_SCROLL_CONDITION }), null, "another NPC is left alone");

  // The export's option: the two conditions, the hand-over box under the first, and no scroll prompt left.
  const el = require("../data/definitions/npc-dialogues.json")["Elnock Inquisitor"];
  const after = el.variants[plugin._test.elnock.AFTER_LEARNING];
  const menu = after.find((step) => step.type === "choice");
  const option = menu.options.find((entry) => entry.text === "Can I have an impling collector's scroll, please?");
  const conditions = option.steps.filter((step) => step.type === "condition");
  assert.deepEqual(conditions.map((step) => step.id), [NO_SCROLL_CONDITION, HAS_SCROLL_CONDITION]);
  assert.equal(conditions[0].steps[0].id, plugin._test.elnock.SCROLL_STEP);
  assert.ok(!JSON.stringify(after).includes("Do you want an impling collector's scroll?"), "the 2023 every-visit offer is gone");
});

test("the scroll hand-over gives one in a box, or nothing with a full inventory", () => {
  const { dialogueAction, ELNOCK_NPC_ID, SCROLL_STEP } = plugin._test.elnock;
  const scroll = core.ItemIdentifiers.IMPLING_SCROLL;
  const p = player();
  const event = { player: p, npcId: ELNOCK_NPC_ID, stepId: SCROLL_STEP, kind: "message" };
  dialogueAction(event);
  assert.equal(event.handled, true);
  assert.equal(p.getInventory().getAmount(scroll), 1);
  assert.deepEqual(event.box, { items: [scroll] }, "the transcript's box with the scroll's picture");
  assert.deepEqual(p.messages, []);

  const full = player({ items: { [ItemIds.BABY_IMPLING_JAR]: 28 } });
  const none = { player: full, npcId: ELNOCK_NPC_ID, stepId: SCROLL_STEP, kind: "message" };
  dialogueAction(none);
  assert.equal(none.handled, true, "his words, which would claim a scroll, are not shown");
  assert.equal(none.box, undefined);
  assert.equal(full.getInventory().getAmount(scroll), 0);
  assert.deepEqual(full.messages, ["You don't have enough inventory space."]);
});

test("Yes to either wheat prompt sets the toggle; No and other menus leave it", () => {
  const { onChoice, ELNOCK_NPC_ID, WHEAT_XP_ON_PROMPT, WHEAT_XP_OFF_PROMPT } = plugin._test.elnock;
  const p = player();
  onChoice({ player: p, npcId: ELNOCK_NPC_ID, option: "No", prompt: WHEAT_XP_ON_PROMPT });
  assert.equal(plugin._test.xpEnabled(p), false);
  onChoice({ player: p, npcId: ELNOCK_NPC_ID, option: "Yes", prompt: WHEAT_XP_ON_PROMPT });
  assert.equal(plugin._test.xpEnabled(p), true);
  onChoice({ player: p, npcId: ELNOCK_NPC_ID, option: "Yes", prompt: "Would you like to buy some impling jars?" });
  assert.equal(plugin._test.xpEnabled(p), true, "another Yes/No is left alone");
  onChoice({ player: p, npcId: ELNOCK_NPC_ID, option: "No", prompt: WHEAT_XP_OFF_PROMPT });
  assert.equal(plugin._test.xpEnabled(p), true);
  onChoice({ player: p, npcId: ELNOCK_NPC_ID, option: "Yes", prompt: WHEAT_XP_OFF_PROMPT });
  assert.equal(plugin._test.xpEnabled(p), false);
  onChoice({ player: p, npcId: 1, option: "Yes", prompt: WHEAT_XP_ON_PROMPT });
  assert.equal(plugin._test.xpEnabled(p), false, "another NPC is left alone");

  // The prompts are the export's, in his menu's wheat answer and the shared wheat branch.
  const el = JSON.stringify(require("../data/definitions/npc-dialogues.json")["Elnock Inquisitor"]);
  for (const prompt of [WHEAT_XP_ON_PROMPT, WHEAT_XP_OFF_PROMPT]) {
    assert.equal(el.split(JSON.stringify(prompt)).length - 1, 2, prompt);
  }
});

test("Elnock's gift is once per account and needs room", () => {
  const p = player();
  assert.equal(plugin._test.gift(p), true);
  assert.equal(p.getInventory().getAmount(ItemIds.INSECT_NET), 1);
  assert.equal(p.getInventory().getAmount(ItemIds.IMPLING_JAR), 7);
  assert.equal(p.getInventory().getAmount(ItemIds.IMPLING_SCROLL), 1);
  assert.equal(p.getAttribute(plugin._test.GIFT_ATTRIBUTE), true);
  assert.equal(plugin._test.gift(p), false);
  assert.equal(p.getInventory().getAmount(ItemIds.IMPLING_JAR), 7);

  const full = player({ items: { [ItemIds.BABY_IMPLING_JAR]: 20 } });
  assert.equal(plugin._test.gift(full), false, "8 free slots are one short of the net, seven jars and the scroll");
  assert.equal(full.getAttribute(plugin._test.GIFT_ATTRIBUTE), undefined, "nothing claimed: he gives it on a later ask");
  assert.equal(full.getInventory().getAmount(ItemIds.INSECT_NET), 0);
  assert.deepEqual(full.messages, ["You don't have enough inventory space."]);
  assert.equal(plugin._test.gift(player({ items: { [ItemIds.BABY_IMPLING_JAR]: 19 } })), true, "9 free slots are enough");
});

test("Elnock equipment exchanges require and consume all three jar stacks", () => {
  const offers = [
    ["repellent", [[ItemIds.BABY_IMPLING_JAR, 3], [ItemIds.YOUNG_IMPLING_JAR, 2], [ItemIds.GOURMET_IMPLING_JAR, 1]], ItemIds.IMP_REPELLENT],
    ["net", [[ItemIds.GOURMET_IMPLING_JAR, 3], [ItemIds.EARTH_IMPLING_JAR, 2], [ItemIds.ESSENCE_IMPLING_JAR, 1]], ItemIds.MAGIC_INSECT_NET],
    ["generator", [[ItemIds.ESSENCE_IMPLING_JAR, 3], [ItemIds.ECLECTIC_IMPLING_JAR, 2], [ItemIds.NATURE_IMPLING_JAR, 1]], ItemIds.JAR_GENERATOR],
  ];
  for (const [key, payment, reward] of offers) {
    for (const [shortId, count] of payment) {
      const items = Object.fromEntries(payment);
      items[shortId] = count - 1;
      const p = player({ items });
      assert.equal(plugin._test.trade(p, key), false, `${key}: each ingredient must be sufficient`);
      for (const [id, amount] of Object.entries(items)) assert.equal(p.getInventory().getAmount(Number(id)), amount, "refusal preserves every input");
      assert.equal(p.getInventory().getAmount(reward), 0);
    }
    const items = Object.fromEntries(payment.map(([id, amount]) => [id, amount + 1]));
    const p = player({ items });
    assert.equal(plugin._test.trade(p, key), true);
    assert.ok(!p.packets.some(([name, id]) => name === "sendSoundEffect" && id === 2266), `${key}: no synth 2266 (only the recorded jars trade has one)`);
    for (const [id] of payment) assert.equal(p.getInventory().getAmount(id), 1, "exact payment leaves each surplus");
    assert.equal(p.getInventory().getAmount(reward), 1);
    assert.equal(plugin._test.trade(p, key), false, "remaining surplus cannot buy another reward");
    assert.equal(p.getInventory().getAmount(reward), 1);
  }
});

test("Elnock's ordinary jar offer still takes one jar of any impling", () => {
  const p = player({ items: { [ItemIds.NINJA_IMPLING_JAR]: 1 } });
  assert.equal(plugin._test.trade(p, "jars"), true);
  assert.equal(p.getInventory().getAmount(ItemIds.NINJA_IMPLING_JAR), 0);
  assert.equal(p.getInventory().getAmount(ItemIds.IMPLING_JAR), 3);
  assert.equal(p.messages.at(-1), "Elnock gives you three impling jars.", "as recorded (a Leagues recording)");
  assert.ok(p.packets.some(([name, id]) => name === "sendSoundEffect" && id === 2266), "synth 2266 plays with the trade");
});

test("a failed trade consumes nothing", () => {
  const p = player({ items: { [ItemIds.GOURMET_IMPLING_JAR]: 2, [ItemIds.EARTH_IMPLING_JAR]: 1 } });
  assert.equal(plugin._test.trade(p, "net"), false);
  assert.equal(p.getInventory().getAmount(ItemIds.GOURMET_IMPLING_JAR), 2);
  assert.equal(p.getInventory().getAmount(ItemIds.EARTH_IMPLING_JAR), 1);
  assert.equal(p.messages.at(-1), "You don't have the required implings in jars to trade for this.");

  const noJars = player();
  assert.equal(plugin._test.trade(noJars, "jars"), false);
});

test("Elnock's Exchange: a shop_frame slot selects ii_elnex, Confirm trades it", () => {
  const elnock = plugin._test.elnock;
  const p = player({ items: { [ItemIds.GOURMET_IMPLING_JAR]: 3, [ItemIds.EARTH_IMPLING_JAR]: 2, [ItemIds.ESSENCE_IMPLING_JAR]: 1 } });
  elnock.openExchange({ player: p });
  assert.equal(p.varbits.get(elnock.SELECTED_VARBIT), 0);
  elnock.selectOffer({ player: p, slot: 6 });
  assert.equal(p.varbits.get(elnock.SELECTED_VARBIT), 3, "captured: slot 6 -> 3");
  elnock.confirmOffer({ player: p });
  assert.equal(p.getInventory().getAmount(ItemIds.JAR_GENERATOR), 0, "slot 6 is the third offer, not the net");
  elnock.selectOffer({ player: p, slot: 3 });
  elnock.confirmOffer({ player: p });
  assert.equal(p.getInventory().getAmount(ItemIds.MAGIC_INSECT_NET), 1, "slot 3: the net, for the complete payment");

  elnock.selectOffer({ player: p, slot: 4 });
  assert.equal(p.varbits.get(elnock.SELECTED_VARBIT), 2, "only the offers' own slots select");
});

test("Trade runs toplevel_mainmodal_open [-1, -1] just before the Exchange opens (issue 6268)", () => {
  const p = player();
  plugin._test.elnock.openExchange({ player: p });
  const opened = p.packets.findIndex(([name]) => name === "sendInterface");
  assert.deepEqual(p.packets[opened], ["sendInterface", 540]);
  assert.deepEqual(p.packets[opened - 1], ["sendInterfaceScript", 2524, [-1, -1]],
    "captured: 2524 directly before if_opensub, so the open's resize sees the default background");
  assert.equal(p.packets.filter(([name]) => name === "sendInterfaceScript").length, 1);
});

test("Puro-Puro roaming implings start invisible, show after two minutes and are replaced when caught", (t) => {
  const roaming = plugin._test.roaming;
  const spawns = [], removed = [];
  roaming.init({ core, spawnNpc: (def) => { const npc = { def, flags: new Map(), getId: () => def.id,
    getSpawnPosition: () => new Location(def.x, def.y, def.z),
    getMovementCoordinator: () => ({ getRadius: () => def.wanderRadius, setRadius: radius => { def.wanderRadius = radius; } }),
    setFlag(key, value) { this.flags.set(key, value); }, setVisible(v) { npc.visible = v; } };
    // Unit API supplies the entity-added callback; native cases below use World.add.
    roaming.configureFlight({ npc }); spawns.push(npc); return npc; }, removeNpc: (npc) => removed.push(npc) });
  roaming.start();
  roaming.shutdown({ stopCalledOff: true });
  assert.equal(roaming.live.size, 24);
  t.after(() => roaming.shutdown());
  assert.equal(spawns.length, 24, "Wiki embedded map: 10 low, 12 mid and 2 high points");
  assert.ok(spawns.every(n => n.flags.get("movement:ignore-clipping") === true));
  for (const n of spawns) {
    const [minX, maxX, minY, maxY] = roaming.WANDER_BOUNDS;
    assert.ok(n.def.x - n.def.wanderRadius >= minX && n.def.x + n.def.wanderRadius <= maxX);
    assert.ok(n.def.y - n.def.wanderRadius >= minY && n.def.y + n.def.wanderRadius <= maxY);
  }
  assert.ok(spawns.every((n) => n.visible === false));
  for (let i = 0; i < roaming.MANIFEST_TICKS; i++) roaming.process();
  assert.ok(spawns.every((n) => n.visible === true));
  const event = { npc: spawns[0], handled: false };
  roaming.caught(event);
  assert.equal(event.handled, true);
  for (let i = 0; i < roaming.CAUGHT_TICKS; i++) roaming.process();
  assert.deepEqual(removed, [spawns[0]]);
  assert.equal(spawns.length, 25, "the caught point receives exactly one replacement");
  assert.deepEqual([spawns[24].def.x, spawns[24].def.y], [spawns[0].def.x, spawns[0].def.y]);
  assert.equal(spawns[24].visible, false);
  roaming.shutdown();
  assert.equal(roaming.live.size, 0);
});

test("Puro-Puro roaming network uses mapped points, crosses cache wheat and replaces a catch", async (t) => {
  // Existing unit cases above use supplied APIs. This last case starts the actual plugin/task route.
  await core.CachePipeline.initialize(require("node:path").resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(require("node:path").resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2592, 4320);
  PluginManager.emitServerStartup({});
  t.after(() => PluginManager.emitServerShutdown({}));
  const roaming = require("../plugins/minigames/impetuousimpulses/Roaming.ImpetuousImpulses");
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const { PathFinder } = require("../dist/game/model/movement/path/PathFinder");
  const { NPCOptionPacketListener } = require("../dist/net/packet/impl/NPCOptionPacketListener");
  const I = core.ItemIdentifiers;
  let index = 19200;
  function actor(test) {
    const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
      close() {}, onData() {}, onError() {}, onClose() {} };
    const p = new Player(new PlayerSession(channel));
    p.setIndex(index++); p.setUsername("puroroam" + p.getIndex()); p.setRegistered(true);
    p.setNeedsPlacement(false); p.setHitpoints(99); p.setAttribute("bot-skip-persistence", true);
    test.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
    return p;
  }
  const inRealm = (at) => at.getZ() === 0 && at.getX() >= 2560 && at.getX() <= 2623
    && at.getY() >= 4288 && at.getY() <= 4351;
  assert.ok(roaming.live.size > 0);
  assert.ok([...roaming.live.keys()].every(npc => !npc.isVisible()));
  for (let tick = 0; tick < 199; tick++) core.TaskManager.process();
  assert.ok([...roaming.live.keys()].every(npc => !npc.isVisible()));
  core.TaskManager.process();
  assert.ok([...roaming.live.keys()].every(npc => npc.isVisible()), "registered task completes manifestation");

  await t.test("the primary Wiki map gives two high-tier points and bounded ordinary wandering", () => {
    assert.equal(roaming.live.size, 24);
    const high = [...roaming.live.values()].filter(state => state.tier === "high").map(state => state.point).sort();
    assert.deepEqual(high, [[2576, 4336], [2610, 4301]]);
    for (const npc of roaming.live.keys()) {
      const at = npc.getSpawnPosition(), radius = npc.getMovementCoordinator().getRadius();
      assert.ok(inRealm(at.transform(-radius, -radius)) && inRealm(at.transform(radius, radius)));
    }
  });

  const scout = actor(t);
  let crossing;
  for (const objects of core.MapObjects.mapObjects.values()) {
    for (const object of objects) {
      const at = object.getLocation();
      if (!inRealm(at) || core.ObjectDefinition.forPlayer(object.getId(), scout)?.getName() !== "Magical wheat") continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const from = at.transform(dx, dy);
        if (inRealm(from) && !core.RegionManager.blocked(from, null)
          && !core.RegionManager.canMovestart(from, at, 1, 1, null)) {
          crossing = { object, from, target: at }; break;
        }
      }
      if (crossing) break;
    }
    if (crossing) break;
  }
  assert.ok(crossing, "active cache must provide an actual clipped magical-wheat edge");
  let flightNpc;
  await t.test("a real roaming impling crosses clipped wheat while a player and normal NPC do not", (sub) => {
    const p = actor(sub), { from, target } = crossing;
    p.setLocation(from.clone());
    const ordinary = core.NPC.create(core.NpcIdentifiers.MAN, from.clone());
    ordinary.setRegistered(true); ordinary.setNeedsPlacement(false);
    sub.after(() => ordinary.setRegistered(false));
    for (const mobile of [p, ordinary]) {
      assert.equal(mobile.hasFlag("movement:ignore-clipping"), false);
      const queue = mobile.getMovementQueue();
      queue.addCheckpoint(target); queue.process();
      assert.ok(mobile.getLocation().equals(from), "ordinary actors retain actual wheat collision");
    }
    flightNpc = [...roaming.live.keys()][0];
    flightNpc.setLocation(from.clone()); flightNpc.setNeedsPlacement(false);
    flightNpc.getMovementQueue().addCheckpoint(target);
    flightNpc.getMovementQueue().process();
    console.log("puro-roaming-motion", JSON.stringify({ wheatId: crossing.object.getId(),
      from: [from.getX(), from.getY()], target: [target.getX(), target.getY()],
      playerBlocked: p.getLocation().equals(from), npcBlocked: ordinary.getLocation().equals(from),
      implingCrossed: flightNpc.getLocation().equals(target) }));
    assert.ok(flightNpc.getLocation().equals(target), "the roaming impling crosses actual cache wheat");
  });

  await t.test("ordinary Catch reaches the roaming owner and completes removal and manifestation tasks", (sub) => {
    const p = actor(sub);
    const npc = [...roaming.live.keys()].find(npc => npc !== flightNpc);
    assert.ok(npc);
    const originalPoint = [...roaming.live.get(npc).point];
    const count = roaming.live.size;
    // Actor location/levels, NPC approach and successful RNG are supplied, not natural travel.
    npc.setLocation(crossing.from.clone()); npc.setNeedsPlacement(false);
    let reached = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      p.setLocation(npc.getLocation().transform(dx, dy));
      if (inRealm(p.getLocation()) && !core.RegionManager.blocked(p.getLocation(), null)
        && PathFinder.reachedEntity(p, npc)) { reached = true; break; }
    }
    assert.ok(reached, "the seeded approach must satisfy the real adjacent-reach predicate");
    p.getSkillManager().setMaxLevel(core.Skill.HUNTER, 99).setCurrentLevels(core.Skill.HUNTER, 99);
    p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.INSECT_NET, 1));
    p.getInventory().adds(I.IMPLING_JAR, 2);
    const definition = npc.getCurrentDefinition(p);
    const option = definition.getActions().findIndex(action => action === "Catch") + 1;
    assert.ok(option > 0); assert.equal(p.busy(), false);
    const rng = sub.mock.method(Math, "random", () => 0);
    new NPCOptionPacketListener().executeOption(p, npc.getIndex(), option);
    assert.equal(p.getInventory().getAmount(I.IMPLING_JAR), 1);
    const filled = [I.BABY_IMPLING_JAR, I.YOUNG_IMPLING_JAR, I.GOURMET_IMPLING_JAR, I.EARTH_IMPLING_JAR,
      I.ESSENCE_IMPLING_JAR, I.ECLECTIC_IMPLING_JAR, I.NATURE_IMPLING_JAR, I.MAGPIE_IMPLING_JAR,
      I.NINJA_IMPLING_JAR, I.DRAGON_IMPLING_JAR, I.LUCKY_IMPLING_JAR];
    assert.equal(filled.reduce((sum, id) => sum + p.getInventory().getAmount(id), 0), 1);
    assert.ok(roaming.live.get(npc).removeAt > 0, "registered catch event gives removal to the roaming controller");
    new NPCOptionPacketListener().executeOption(p, npc.getIndex(), option);
    rng.mock.restore();
    assert.equal(p.getInventory().getAmount(I.IMPLING_JAR), 1, "a repeated Catch cannot consume another jar");
    assert.equal(filled.reduce((sum, id) => sum + p.getInventory().getAmount(id), 0), 1);
    assert.equal(roaming.live.size, count, "repeat click does not create another replacement");
    core.TaskManager.process(); assert.ok(roaming.live.has(npc));
    core.TaskManager.process(); assert.equal(roaming.live.has(npc), false);
    assert.equal(npc.isRegistered(), false);
    assert.equal(roaming.live.size, count, "exactly one replacement preserves network size");
    const replacement = [...roaming.live].find(([candidate, state]) => candidate !== npc
      && state.point[0] === originalPoint[0] && state.point[1] === originalPoint[1])[0];
    assert.equal(replacement.isVisible(), false);
    assert.equal(replacement.hasFlag("movement:ignore-clipping"), true);
    assert.ok(replacement.getSpawnPosition().equals(new core.Location(...originalPoint, 0)));
    const radius = replacement.getMovementCoordinator().getRadius();
    assert.ok(inRealm(replacement.getSpawnPosition().transform(-radius, -radius))
      && inRealm(replacement.getSpawnPosition().transform(radius, radius)));
    // Supply the same reachable approach; only the replacement's hidden state changes.
    replacement.setLocation(crossing.from.clone()); replacement.setNeedsPlacement(false);
    assert.ok(PathFinder.reachedEntity(p, replacement));
    const hiddenOption = replacement.getCurrentDefinition(p).getActions().findIndex(action => action === "Catch") + 1;
    assert.ok(hiddenOption > 0);
    new NPCOptionPacketListener().executeOption(p, replacement.getIndex(), hiddenOption);
    assert.equal(p.getInventory().getAmount(I.IMPLING_JAR), 1, "pre-manifest Catch preserves the empty jar");
    assert.equal(filled.reduce((sum, id) => sum + p.getInventory().getAmount(id), 0), 1);
    assert.equal(roaming.live.get(replacement).removeAt, 0);
    assert.equal(roaming.live.size, count);
    replacement.setLocation(replacement.getSpawnPosition().clone());
    for (let tick = 0; tick < 199; tick++) core.TaskManager.process();
    assert.equal(replacement.isVisible(), false);
    core.TaskManager.process(); assert.equal(replacement.isVisible(), true);
  });
});

test("Puro-Puro fixed implings use world spawns, cross wheat and return after a catch", async (t) => {
  await core.CachePipeline.initialize(require("node:path").resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(require("node:path").resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2592, 4320);
  t.after(() => PluginManager.emitServerShutdown({}));
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const { PathFinder } = require("../dist/game/model/movement/path/PathFinder");
  const { NPCOptionPacketListener } = require("../dist/net/packet/impl/NPCOptionPacketListener");
  const roaming = require("../plugins/minigames/impetuousimpulses/Roaming.ImpetuousImpulses");
  const N = core.NpcIdentifiers, I = core.ItemIdentifiers;
  const fixedIds = new Set([N.BABY_IMPLING_2, N.YOUNG_IMPLING_2, N.GOURMET_IMPLING_2,
    N.EARTH_IMPLING_2, N.ESSENCE_IMPLING_2, N.ECLECTIC_IMPLING_2]);
  const inRealm = at => at.getZ() === 0 && at.getX() >= 2560 && at.getX() <= 2623
    && at.getY() >= 4288 && at.getY() <= 4351;
  let index = 19300;
  function actor(sub) {
    const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
      close() {}, onData() {}, onError() {}, onClose() {} };
    const p = new Player(new PlayerSession(channel));
    p.setIndex(index++); p.setUsername("purofixed" + p.getIndex()); p.setRegistered(true);
    p.setNeedsPlacement(false); p.setHitpoints(99); p.setAttribute("bot-skip-persistence", true);
    sub.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
    return p;
  }
  // Same producer as ordinary world entry: definitions load into pending regions, then activate nearby.
  assert.equal(new core.NpcSpawnDefinitionLoader().load(), true);
  PluginManager.emitServerStartup({});
  core.NpcSpawnDefinitionLoader.activateNear(new core.Location(2592, 4320, 0));
  const worldSpawns = [...core.World.getNpcs()].filter(npc =>
    npc?.getSpawnLineage()?.owner === core.NpcSpawnDefinitionLoader.LINEAGE_OWNER);
  const lineages = new Set(worldSpawns.map(npc => npc.getSpawnLineage()));
  t.after(() => { for (const lineage of lineages) lineage.retire(); });
  const fixed = worldSpawns.filter(npc => inRealm(npc.getSpawnPosition()) && fixedIds.has(npc.getId()));
  assert.equal(fixed.length, 51, "actual world definitions supply the Wiki's fixed population");
  const unchangedCount = () => [...core.World.getNpcs()].filter(npc => npc && fixed.includes(npc)).length;
  const scout = actor(t);
  let crossing;
  const wallRecords = [];
  for (const objects of core.MapObjects.mapObjects.values()) {
    for (const object of objects) {
      const at = object.getLocation();
      if (!inRealm(at)) continue;
      if (object.getType() >= 0 && object.getType() <= 3) {
        const definition = core.ObjectDefinition.forPlayer(object.getId(), scout);
        wallRecords.push({ id: object.getId(), name: definition?.getName(), type: object.getType(),
          face: object.getFace(), position: [at.getX(), at.getY(), at.getZ()], solid: definition?.isSolid(),
          nearFixedWanderSquare: fixed.some(npc => {
            const home = npc.getSpawnPosition(), radius = npc.getMovementCoordinator().getRadius();
            return Math.abs(home.getX() - at.getX()) <= radius + 1 && Math.abs(home.getY() - at.getY()) <= radius + 1;
          }) });
      }
      if (crossing || core.ObjectDefinition.forPlayer(object.getId(), scout)?.getName() !== "Magical wheat") continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const from = at.transform(dx, dy);
        if (inRealm(from) && !core.RegionManager.blocked(from, null)
          && !core.RegionManager.canMovestart(from, at, 1, 1, null)) {
          crossing = { object, from, target: at }; break;
        }
      }
    }
  }
  assert.ok(crossing, "the active cache supplies an actual clipped wheat edge");
  console.log("puro-fixed-map-walls", JSON.stringify(wallRecords));

  const insideWalls = at => at.getZ() === 0 && at.getX() >= 2562 && at.getX() <= 2621
    && at.getY() >= 4290 && at.getY() <= 4349;
  await t.test("actual perimeter walls block players and bound every fixed and roaming wander square", sub => {
    for (const [axis, boundary, face, dx, dy] of [
      [0, 2561, 2, 1, 0], [0, 2622, 0, -1, 0],
      [1, 4289, 1, 0, 1], [1, 4350, 3, 0, -1],
    ]) {
      const wall = wallRecords.find(w => w.type === 0 && w.face === face && w.position[axis] === boundary);
      assert.ok(wall?.solid, "cache supplies the expected solid enclosing edge and orientation");
      const target = new core.Location(...wall.position), from = target.transform(dx, dy);
      assert.ok(insideWalls(from));
      assert.equal(core.RegionManager.canMovestart(from, target, 1, 1, null), false);
      const p = actor(sub); p.setLocation(from);
      p.getMovementQueue().addCheckpoint(target); p.getMovementQueue().process();
      assert.ok(p.getLocation().equals(from), "ordinary player cannot cross the actual enclosing wall");
    }
    const population = [...fixed, ...roaming.live.keys()];
    const escaping = population.filter(npc => {
      const home = npc.getSpawnPosition(), radius = npc.getMovementCoordinator().getRadius();
      return !insideWalls(home.transform(-radius, -radius)) || !insideWalls(home.transform(radius, radius));
    });
    console.log("puro-perimeter-containment", JSON.stringify({ fixed: fixed.length,
      roaming: roaming.live.size, escapingSquares: escaping.length }));
    assert.equal(escaping.length, 0, "complete sampled destination squares stay inside all enclosing edges");
  });

  await t.test("the real fixed coordinator keeps supplied extreme wander rolls inside the walls", sub => {
    const npc = fixed.find(n => n.getSpawnPosition().getX() === 2563 && n.getSpawnPosition().getY() === 4291);
    assert.ok(npc, "actual southwest edge spawn is present");
    const home = npc.getSpawnPosition().clone();
    assert.ok(npc.getMovementCoordinator().getRadius() > 0, "the edge impling can actually wander");
    // Supply active-region and extreme random rolls; exercise coordinator and queue, not natural timing.
    sub.mock.method(core.World, "isLocationActive", () => true);
    for (const roll of [0, 0.999999]) {
      npc.setLocation(home.clone()); npc.setNeedsPlacement(false); npc.getMovementQueue().reset();
      const draws = [0, roll, roll];
      const rng = sub.mock.method(Math, "random", () => draws.shift() ?? roll);
      npc.getMovementCoordinator().process();
      rng.mock.restore();
      for (let tick = 0; tick < 12; tick++) {
        npc.getMovementQueue().process();
        assert.ok(insideWalls(npc.getLocation()), "each actual step stays on the interior side of the perimeter");
      }
      const radius = npc.getMovementCoordinator().getRadius(), sign = roll === 0 ? -1 : 1;
      assert.ok(npc.getLocation().equals(home.transform(sign * radius, sign * radius)),
        "the coordinator completes its supplied extreme destination");
    }
    npc.setLocation(home); npc.getMovementQueue().reset();
  });

  await t.test("all fixed spawns fly with ordinary wander targets contained inside the realm", () => {
    const outOfBounds = fixed.filter(npc => {
      const at = npc.getSpawnPosition(), radius = npc.getMovementCoordinator().getRadius();
      return !inRealm(at.transform(-radius, -radius)) || !inRealm(at.transform(radius, radius));
    });
    console.log("puro-fixed-population", JSON.stringify({ count: fixed.length,
      minRadius: Math.min(...fixed.map(npc => npc.getMovementCoordinator().getRadius())),
      outOfBounds: outOfBounds.length }));
    assert.ok(fixed.every(npc => npc.hasFlag("movement:ignore-clipping")));
    assert.equal(outOfBounds.length, 0);
    assert.ok(worldSpawns.filter(npc => inRealm(npc.getSpawnPosition()) && !fixedIds.has(npc.getId()))
      .every(npc => !npc.hasFlag("movement:ignore-clipping")), "other world-spawned realm NPCs keep collision");
    // The radius is the spawn row's measured wanderRadius (capture-set since 28 Nov); no impling may wander further than its row.
    const rows = new Map(require("../data/definitions/npc-spawns.json")
      .map(row => [`${row.id}:${row.x}:${row.y}:${row.level ?? 0}`, row.wanderRadius ?? 5]));
    assert.ok(fixed.every(npc => {
      const at = npc.getSpawnPosition();
      const row = rows.get(`${npc.getId()}:${at.getX()}:${at.getY()}:${at.getZ()}`);
      return row !== undefined && npc.getMovementCoordinator().getRadius() <= row;
    }), "no wander radius grows past its spawn row");
  });

  await t.test("a world-spawned impling crosses cache wheat while ordinary actors remain clipped", sub => {
    const { from, target } = crossing;
    const p = actor(sub); p.setLocation(from.clone());
    const ordinary = core.NPC.create(N.MAN, from.clone());
    assert.equal(core.World.getNpcs().add(ordinary), true);
    ordinary.setNeedsPlacement(false);
    sub.after(() => core.World.getNpcs().remove(ordinary));
    const overworld = core.NPC.create(N.BABY_IMPLING_2, new core.Location(3000, 3200, 0));
    assert.equal(core.World.getNpcs().add(overworld), true);
    sub.after(() => core.World.getNpcs().remove(overworld));
    assert.equal(overworld.hasFlag("movement:ignore-clipping"), false, "other realms are not opted in");
    for (const mobile of [p, ordinary]) {
      assert.equal(mobile.hasFlag("movement:ignore-clipping"), false);
      mobile.getMovementQueue().addCheckpoint(target); mobile.getMovementQueue().process();
      assert.ok(mobile.getLocation().equals(from));
    }
    const npc = fixed.find(npc => npc.getId() === N.GOURMET_IMPLING_2);
    npc.setLocation(from.clone()); npc.setNeedsPlacement(false);
    npc.getMovementQueue().addCheckpoint(target); npc.getMovementQueue().process();
    console.log("puro-fixed-motion", JSON.stringify({ wheatId: crossing.object.getId(),
      from: [from.getX(), from.getY()], target: [target.getX(), target.getY()],
      playerBlocked: p.getLocation().equals(from), npcBlocked: ordinary.getLocation().equals(from),
      implingCrossed: npc.getLocation().equals(target) }));
    assert.ok(npc.getLocation().equals(target));
  });

  for (const [label, npcId, jarId, respawnTicks] of [
    ["baby", N.BABY_IMPLING_2, I.BABY_IMPLING_JAR, 7],
    ["earth", N.EARTH_IMPLING_2, I.EARTH_IMPLING_JAR, 50],
  ]) await t.test(`${label}: packet Catch, conservation and ${respawnTicks}-tick return permit another ordinary catch`, sub => {
    const p = actor(sub), npc = fixed.find(npc => npc.getId() === npcId), home = npc.getSpawnPosition().clone();
    const radiusBefore = npc.getMovementCoordinator().getRadius();
    assert.equal(npc.getMovementQueue().isMovementBlocked(), false);
    npc.setLocation(crossing.from.clone()); npc.setNeedsPlacement(false);
    let reached = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      p.setLocation(npc.getLocation().transform(dx, dy));
      if (inRealm(p.getLocation()) && !core.RegionManager.blocked(p.getLocation(), null)
        && PathFinder.reachedEntity(p, npc)) { reached = true; break; }
    }
    assert.ok(reached, "supplied approach satisfies the real reach predicate");
    p.getSkillManager().setMaxLevel(core.Skill.HUNTER, 99).setCurrentLevels(core.Skill.HUNTER, 99);
    p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.INSECT_NET, 1));
    p.getInventory().adds(I.IMPLING_JAR, 2);
    const option = npc.getCurrentDefinition(p).getActions().findIndex(action => action === "Catch") + 1;
    assert.ok(option > 0); assert.equal(p.busy(), false);
    const rng = sub.mock.method(Math, "random", () => 0);
    const click = () => new NPCOptionPacketListener().executeOption(p, npc.getIndex(), option);
    click(); click();
    assert.equal(p.getInventory().getAmount(I.IMPLING_JAR), 1);
    assert.equal(p.getInventory().getAmount(jarId), 1);
    assert.equal(roaming.live.has(npc), false, "fixed returns stay owned by Hunter, not the roaming controller");
    core.TaskManager.process(); assert.equal(npc.isVisible(), true);
    core.TaskManager.process(); assert.equal(npc.isVisible(), false);
    click();
    assert.equal(p.getInventory().getAmount(I.IMPLING_JAR), 1, "hidden Catch does not use a jar");
    for (let tick = 0; tick < respawnTicks - 1; tick++) core.TaskManager.process();
    assert.equal(npc.isVisible(), false);
    core.TaskManager.process();
    assert.equal(npc.isVisible(), true);
    assert.equal(npc.untargetable === true, false);
    assert.ok(npc.getLocation().equals(home));
    assert.equal(npc.getMovementQueue().isMovementBlocked(), false, "return restores ordinary movement");
    assert.equal(npc.getMovementCoordinator().getRadius(), radiusBefore, "return preserves capped radius");
    assert.equal(unchangedCount(), 51, "returns preserve exactly the original fixed actors");
    // Supply the next reachable approach to its restored home; no travel/client claim.
    let homeReached = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      p.setLocation(home.transform(dx, dy));
      if (inRealm(p.getLocation()) && !core.RegionManager.blocked(p.getLocation(), null)
        && PathFinder.reachedEntity(p, npc)) { homeReached = true; break; }
    }
    assert.ok(homeReached, "the restored home has a real reachable approach");
    click();
    assert.equal(p.getInventory().getAmount(I.IMPLING_JAR), 0);
    assert.equal(p.getInventory().getAmount(jarId), 2);
    rng.mock.restore();
    for (let tick = 0; tick < respawnTicks + 2; tick++) core.TaskManager.process();
    assert.equal(npc.isVisible(), true);
    assert.ok(npc.getLocation().equals(home));
    assert.equal(npc.getMovementQueue().isMovementBlocked(), false, "return restores ordinary movement");
    assert.equal(npc.getMovementCoordinator().getRadius(), radiusBefore, "return preserves capped radius");
    assert.equal(npc.hasFlag("movement:ignore-clipping"), true, "flight survives the fixed return path");
    assert.equal(unchangedCount(), 51);
  });
});

/** A buyer in a real conversation with Elnock: the dialogue runner, his imported transcript and the sales unit. */
function jarBuyer(t, { coins = 100000, filled = 0 } = {}) {
  const sales = plugin._test.jarSales;
  const { DialogueManager } = require("../dist/game/model/dialogues/DialogueManager");
  const { startTranscript } = require("../plugins/quests/QuestRuntime");
  const items = new Map([[ItemIds.COINS, coins], [ItemIds.BABY_IMPLING_JAR, filled]]);
  const attributes = new Map(), menus = [], prompts = [], lines = [], messages = [];
  const stack = new core.Item(ItemIds.COINS, coins);
  let amountAction = null;
  const sender = new Proxy({
    getChatboxGroupId: () => -1,
    sendEnterAmountPrompt: (title) => { prompts.push(title); return sender; },
  }, { get: (target, name) => target[name] ?? (() => sender) });
  const p = {
    getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getUsername: () => "Buyer", getDisplayName: () => "Buyer", getPacketSender: () => sender,
    getDialogueManager: () => manager, sendMessage: (message) => messages.push(message),
    setEnteredAmountAction: (action) => { amountAction = action; },
    getEquipment: () => ({ getItems: () => [] }), getLocation: () => FIELD,
    getInventory: () => ({
      getItems: () => [stack],
      deleteAtSlot(slot, cost) {
        assert.equal(slot, 0);
        stack.setAmount(stack.getAmount() - cost);
        items.set(ItemIds.COINS, stack.getAmount());
      },
      getAmount: (id) => items.get(id) ?? 0,
      contains: (id) => (items.get(id) ?? 0) > 0,
      containsNumber: (id) => (items.get(id) ?? 0) > 0,
      adds: (id, amount) => items.set(id, (items.get(id) ?? 0) + amount),
      deleteNumber: (id, amount) => items.set(id, items.get(id) - amount),
      refreshItems() {},
      // Coins are one stack; jars take a slot each.
      getFreeSlots: () => 28 - [...items]
        .reduce((sum, [id, held]) => sum + (id === ItemIds.COINS ? Math.min(held, 1) : held), 0),
    }),
  };
  const manager = new DialogueManager(p);
  const handlers = new Map();
  const api = {
    core,
    emitCustomEvent: (name, payload) => {
      for (const handler of handlers.get(name) ?? []) handler(payload);
      if (name === "npc-dialogue:line" && payload.step.npc !== undefined) lines.push(payload.text);
    },
    onCustomEvent: (name, handler) => handlers.set(name, [...(handlers.get(name) ?? []), handler]),
    onNpcDialogueCondition: (handler) => t.mock.method(PluginManager, "emitNpcDialogueCondition",
      (event) => handler(event) ?? null),
    persistAttribute() {},
    sendMultiChatboxPrompt: (_player, title, ...options) => menus.push({ title, options }),
  };
  require("../plugins/minigames/impetuousimpulses/JarSales.ImpetuousImpulses")(api);
  const tasks = captureTasks(t);
  /** One game tick: each waiting countdown is a tick long here. */
  const tick = () => tasks.splice(0).forEach((task) => task.execute());
  const click = () => manager.advance();

  /** Clicks through lines and ticks until the chat waits on a menu or a number, or ends. */
  const play = () => {
    const open = menus.length, asked = prompts.length;
    for (let steps = 0; steps < 50 && menus.length === open && prompts.length === asked; steps++) {
      const current = manager.getCurrent();
      if (current && !current.isSelfAdvancing?.()) click();
      else if (tasks.length) tick();
      else return;
    }
  };
  return {
    attributes, menus, prompts, lines, messages, tick, click,
    close: () => manager.reset(),
    start() {
      startTranscript(api, p, sales.ELNOCK_NPC_ID, sales.PAGE, sales.AFTER_LEARNING,
        (steps) => steps.find((step) => step.type === "choice" && step.options.some((option) => option.text === sales.BUY_OPTION))
          .options.find((option) => option.text === sales.BUY_OPTION).steps);
    },
    enter: (amount) => amountAction.execute(amount),
    jars: () => items.get(ItemIds.IMPLING_JAR) ?? 0,
    coins: () => items.get(ItemIds.COINS) ?? 0,
    ask() {
      this.start();
      play();
    },
    answer(amount) { amountAction.execute(amount); play(); },
    choose(label) {
      const { options } = menus.at(-1);
      options[options.indexOf(label) + 1]();
      play();
    },
  };
}

test("buying jars asks how many, confirms the total and charges 2,000 a jar", (t) => {
  const buyer = jarBuyer(t);
  buyer.ask();
  assert.deepEqual(buyer.prompts, ["How many jars would you like to purchase? (1 - 10)"]);
  assert.deepEqual(buyer.lines, [
    "I usually prefer trading these jars for implings, but if you desperately need them I'm willing to sell you up to 10 jars per day.",
    "I will sell these jars for 2,000 coins each. How many would you like to purchase?",
  ]);
  buyer.answer(3);
  assert.equal(buyer.lines.at(-1), "So you would like to purchase 3 jars, costing you a total of 6,000 coins. Is that correct?");
  assert.equal(buyer.menus.at(-1).title, "Purchase 3 impling jars for 6,000 coins?");
  assert.equal(buyer.jars(), 0, "nothing changes hands before Yes");
  buyer.choose("Yes");
  assert.equal(buyer.jars(), 3);
  assert.equal(buyer.coins(), 94000);
  assert.equal(buyer.lines.at(-1), "Here you go. You can come back if you need more and tomorrow I will have another 10 jars ready for purchase.");
  assert.deepEqual(buyer.messages, []);
});

test("the count prompt, the total line and the menu each wait a tick", (t) => {
  const buyer = jarBuyer(t);
  const total = "So you would like to purchase 2 jars, costing you a total of 4,000 coins. Is that correct?";
  buyer.start();
  buyer.click(); // past the player's question
  buyer.click(); // "I usually prefer..."
  buyer.click(); // "I will sell these jars..."
  assert.equal(buyer.prompts.length, 0);
  buyer.tick();
  assert.equal(buyer.prompts.length, 1);
  buyer.enter(2);
  assert.notEqual(buyer.lines.at(-1), total);
  buyer.tick();
  assert.equal(buyer.lines.at(-1), total);
  buyer.click();
  assert.equal(buyer.menus.length, 0);
  buyer.tick();
  assert.equal(buyer.menus.length, 1);
});

test("closing the chat during a wait stops the sale there", (t) => {
  const buyer = jarBuyer(t);
  const toPrompt = () => { buyer.start(); buyer.click(); buyer.click(); buyer.click(); };
  toPrompt();
  buyer.close();
  buyer.tick();
  assert.equal(buyer.prompts.length, 0, "no prompt");
  toPrompt();
  buyer.tick();
  const said = buyer.lines.length;
  buyer.enter(2);
  buyer.close();
  buyer.tick();
  assert.equal(buyer.lines.length, said, "no total line");
});

test("too many asks again, and ten jars is the day's lot", (t) => {
  const buyer = jarBuyer(t);
  const { BOUGHT_ATTRIBUTE } = plugin._test.jarSales;
  buyer.ask();
  buyer.answer(3);
  buyer.choose("Yes");
  buyer.ask();
  assert.equal(buyer.prompts.at(-1), "How many jars would you like to purchase? (1 - 7)");
  buyer.answer(8);
  assert.equal(buyer.lines.at(-1), "That's too many, I can let you purchase a maximum of 7 jars for a total of 14,000 coins today.");
  assert.equal(buyer.prompts.length, 3, "the number prompt comes back");
  buyer.answer(7);
  assert.equal(buyer.menus.at(-1).title, "Purchase 7 impling jars for 14,000 coins?");
  buyer.choose("Yes");
  assert.equal(buyer.jars(), 10);
  assert.equal(buyer.coins(), 80000);
  assert.equal(buyer.lines.at(-1), "Here you go. If you need some more I'll have 10 new jars ready for purchase tomorrow.");
  buyer.ask();
  assert.equal(buyer.lines.at(-1), "You've already purchased 10 jars today, that's enough. Please come back tomorrow if you'd like to buy more.");
  assert.equal(buyer.prompts.length, 3);
  // Yesterday's purchases do not count.
  buyer.attributes.set(BOUGHT_ATTRIBUTE, { day: "2000-01-01", count: 10 });
  buyer.ask();
  assert.equal(buyer.prompts.at(-1), "How many jars would you like to purchase? (1 - 10)");
});

test("no jars change hands for 0, No, too few coins or too little room", (t) => {
  const refused = "My time is valuable, please give me a serious offer next time.";
  const none = jarBuyer(t);
  none.ask();
  none.answer(0);
  assert.equal(none.lines.at(-1), refused);
  none.ask();
  none.answer(2);
  none.choose("No");
  assert.equal(none.lines.at(-1), refused);
  assert.deepEqual([none.jars(), none.coins()], [0, 100000]);

  // Not even one jar's worth: the Wiki's line before the prompt, and the talk ends.
  const broke = jarBuyer(t, { coins: 1999 });
  broke.ask();
  assert.equal(broke.prompts.length, 0, "no count prompt");
  assert.equal(broke.lines.at(-1), "I will sell these jars for 2,000 coins each. How many would you like to purchase?");
  assert.deepEqual([broke.jars(), broke.coins()], [0, 1999]);

  const poor = jarBuyer(t, { coins: 3999 });
  poor.ask();
  poor.answer(2);
  poor.choose("Yes");
  assert.equal(poor.lines.at(-1), "You don't seem to have brought enough coins, please come back with 4,000 coins if you'd like to buy the jars.");
  assert.deepEqual([poor.jars(), poor.coins()], [0, 3999]);

  // rsprox database 1104, tick 699: the game message and nothing more from him.
  const full = jarBuyer(t, { filled: 28 - 1 });
  full.ask();
  full.answer(1);
  const said = full.lines.length;
  full.choose("Yes");
  assert.deepEqual(full.messages, [plugin._test.jarSales.NO_ROOM_MESSAGE]);
  assert.equal(full.lines.length, said);
  assert.deepEqual([full.jars(), full.coins()], [0, 100000]);

  // Spending the last coin frees their slot for the jar.
  const exact = jarBuyer(t, { coins: 2000, filled: 27 });
  exact.ask();
  exact.answer(1);
  exact.choose("Yes");
  assert.deepEqual([exact.jars(), exact.coins(), exact.messages], [1, 0, []]);
});

test("his later menu offers the jar sales; his first one does not", () => {
  const el = require("../data/definitions/npc-dialogues.json")["Elnock Inquisitor"];
  const { BEFORE_LEARNING } = plugin._test.elnock;
  const { BUY_OPTION, afterPrompt, AFTER_LEARNING, INPUT_STEP } = plugin._test.jarSales;
  assert.ok(!JSON.stringify(el.variants[BEFORE_LEARNING]).includes(BUY_OPTION), "the Wiki's first conversation has no jar sale");
  const menu = el.variants[AFTER_LEARNING].find((step) => step.type === "choice" && step.options.some((option) => option.text === BUY_OPTION));
  const buy = menu.options.find((option) => option.text === BUY_OPTION).steps;
  assert.deepEqual(buy[0], { player: BUY_OPTION });
  // What follows the number prompt, replayed after "That's too many".
  const rest = buy.slice(buy.findIndex((step) => step.id === INPUT_STEP) + 1);
  assert.ok(rest.length > 0);
  assert.deepEqual(afterPrompt(el.variants[AFTER_LEARNING]), rest);
});
