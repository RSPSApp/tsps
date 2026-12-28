// Run after `yarn build`: node --test tests/barbarian-training.test.cjs
// Barbarian Training's rod fishing and Herblore sections, through the real Herblore mixing and
// the real Barbarian Training transcript (npc-dialogues.json, read the way NpcDialogues serves it).
const assert = require("node:assert/strict");
const path = require("path");
const { test, before } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { PluginManager } = require("../dist/plugins/PluginManager");
const Herblore = require("../plugins/skills/Herblore.plugin");
const Training = require("../plugins/npcs/BarbarianTraining.plugin");
const T = Training._test;

let core;
let transcript;
const hooks = { itemOnItem: [], before: [], objects: new Map(), events: new Map() };

const api = new Proxy({
  onItemOnItem(handler) { hooks.itemOnItem.push(handler); },
  onBeforeNpcInteraction(handler) { hooks.before.push(handler); },
  onObjectInteraction(name, actions) { hooks.objects.set(name, actions); },
  onCustomEvent(name, handler) { if (!hooks.events.has(name)) hooks.events.set(name, []); hooks.events.get(name).push(handler); },
  emitCustomEvent(name, request) {
    for (const handler of hooks.events.get(name) ?? []) handler(request);
    if (name === "quest:is-complete") request.complete = true;
    // NpcDialogues' "npc-dialogue:start": an exact variant of Otto's page, handed to `select`.
    if (name === "npc-dialogue:start" && request.npcId === core.NpcIdentifiers.OTTO_GODBLESSED) {
      const steps = transcript.variants[request.variant];
      if (steps) request.select(steps);
    }
  },
}, { get: (target, key) => (key === "core" ? core : key in target ? target[key] : () => {}) });

before(async () => {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  transcript = require("../data/definitions/npc-dialogues.json")["Barbarian Training"];
  Herblore.register(api);
  Training.register(api);
});

const obj = (name) => core.CacheDefinitions.getObjId(name);

function inventory(names) {
  const slots = Array(28).fill(null);
  names.forEach((name, index) => { slots[index] = new core.Item(typeof name === "number" ? name : obj(name), 1); });
  const self = {
    getFreeSlots: () => slots.filter((item) => !item).length,
    isFull() { return this.getFreeSlots() === 0; },
    getItems: () => slots.map((item) => item ?? new core.Item(-1, 0)),
    getAmount: (id) => slots.filter((item) => item?.getId() === id).length,
    contains: (id) => slots.some((item) => item?.getId() === id),
    refreshItems: () => self,
    addItem(item) { slots[slots.indexOf(null)] = new core.Item(item.getId(), 1); return self; },
    adds(id) { return self.addItem(new core.Item(id, 1)); },
    deleteNumber(id) { const slot = slots.findIndex((item) => item?.getId() === id); if (slot >= 0) slots[slot] = null; return self; },
    deleteAtSlot(slot) { slots[slot] = null; return self; },
    count: (name) => self.getAmount(obj(name)),
  };
  return self;
}

function player(names = [], level = 99) {
  const sent = { messages: [], spam: [], varbits: new Map(), xp: 0, made: [] };
  const attributes = new Map();
  const inv = inventory(names);
  const here = { isWithinDistance: () => true };
  const sender = new Proxy({
    sendVarbit(id, value) { sent.varbits.set(id, value); return sender; },
    sendTypedMessage(type, text) { sent.spam.push(text); return sender; },
  }, { get: (target, key) => key in target ? target[key] : () => sender });
  const who = {
    sent, inv, level, chain: null,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => inv,
    getPacketSender: () => sender,
    getLocation: () => here,
    getUsername: () => "Tester",
    getSkillManager: () => ({ getCurrentLevel: () => who.level, getMaxLevel: () => who.level, addExperiences(skill, xp) { sent.xp += xp; } }),
    sendMessage(text) { sent.messages.push(text); },
    getDialogueManager: () => ({ startDialogues(chain) { who.chain = chain; } }),
    performAnimation() {}, getIndex: () => 1,
  };
  return who;
}

/**
 * Continues through the open chat chain as the player would: spoken lines and boxes are
 * collected, actions run (and may open the next chain), and it stops at a menu or the end.
 */
function read(who) {
  const said = [];
  for (;;) {
    const chain = who.chain;
    if (!chain) return { said, options: null };
    const entries = [...chain.getDialogues().entries()].sort(([a], [b]) => a - b).map(([, entry]) => entry);
    let replaced = false;
    for (const entry of entries) {
      if (entry instanceof core.OptionDialogue) return { said, options: entry.getOptions(), menu: entry };
      if (entry instanceof core.ActionDialogue) {
        who.chain = null;
        entry.send(who);
        if (who.chain) { replaced = true; break; }
        continue;
      }
      if (typeof entry.getText === "function") said.push(entry.getText());
    }
    if (!replaced) { who.chain = null; return { said, options: null }; }
  }
}

function pick(who, shown, option) {
  const index = shown.options.indexOf(option);
  assert.ok(index >= 0, `"${option}" in ${JSON.stringify(shown.options)}`);
  who.chain = null;
  shown.menu.execute(index + 1);
  return read(who);
}

const otto = { getLocation: () => ({}) };
const INTRO_OPENING = "Good day! You seem a hearty warrior. Maybe even some barbarian blood in that body of yours?";
const NOTES = "Do you have anything for me?";
const SPIRITS = "Could you tell me more of these spirits you continually refer to?";

function talk(who) {
  const definition = core.NpcDefinition.forId(core.NpcIdentifiers.OTTO_GODBLESSED);
  const event = { player: who, npc: otto, npcId: core.NpcIdentifiers.OTTO_GODBLESSED, definition, clickType: 1, handled: false };
  for (const handler of hooks.before) handler(event);
  assert.equal(event.handled, true);
  const greeting = read(who);
  // A new player hears the first-time introduction; "You think so?" leads to the topics.
  if (greeting.said[0] === INTRO_OPENING) return pick(who, greeting, T.INTRO.youThinkSo);
  assert.deepEqual(greeting.said, ["Good day to you, hearty warrior! May the spirits guide you."]);
  return greeting;
}

/** Early training goes straight to topics; the later top menu has a training choice. */
function topicsOf(who) {
  const shown = talk(who);
  return shown.options.includes(T.TOPIC.training) ? pick(who, shown, T.TOPIC.training) : shown;
}

function use(who, used, usedWith) {
  const event = { player: who, usedItemId: obj(used), usedWithItemId: obj(usedWith), handled: false };
  const made = (payload) => who.sent.made.push(payload.itemId);
  hooks.events.get("herblore:made").push(made);
  try { for (const handler of hooks.itemOnItem) handler(event); }
  finally { hooks.events.get("herblore:made").splice(hooks.events.get("herblore:made").indexOf(made), 1); }
  return event.handled;
}

const stages = (who) => ({ fishingRod: T.state(who).fishingRod, herblore: T.state(who).herblore });

test("each topic's lines come from the Barbarian Training transcript, its player line first", () => {
  const who = player();
  for (const [variant, option] of [
    ["starting-off-after-speaking-to-him-once", T.TOPIC.harpoon],
    ["starting-off-after-speaking-to-him-once-talking-to-otto-again-without-doing-as-he-asks", T.TOPIC.harpoon],
    ["fishing", T.TOPIC.harpoonDone],
    ["starting-off-after-speaking-to-him-once", T.TOPIC.rod],
    ["starting-off-after-speaking-to-him-once-talking-to-otto-again-without-doing-as-he-asks", T.TOPIC.rod],
    ["fishing", T.TOPIC.rodDone],
    ["herblore", T.TOPIC.herblore],
    ["herblore-speaking-to-otto-again-without-an-attack-mix", T.TOPIC.herblore],
    ["herblore-speaking-to-otto-with-an-attack-mix", T.TOPIC.herbloreDone],
  ]) {
    const lines = T.topicLines(who, otto, core.NpcIdentifiers.OTTO_GODBLESSED, variant, option);
    assert.ok(lines.length >= 3, `${variant}: ${lines.length} lines`);
    assert.deepEqual(lines[0], { player: option }, variant);
  }
});

test("Otto teaches rod fishing first; the bed gives the rod and a leaping fish completes it", () => {
  const who = player();
  let shown = talk(who);
  assert.deepEqual(shown.options, [T.TOPIC.harpoon, T.TOPIC.rod, T.TOPIC.firemaking, T.TOPIC.farming, T.TOPIC.leave]);
  shown = pick(who, shown, T.TOPIC.rod);
  assert.ok(shown.said.includes("Certainly. Take the rod from under my bed and fish in the lake. When you have caught a few fish, I am sure you will be ready to talk more with me."));
  assert.deepEqual(stages(who), { fishingRod: 1, herblore: 0 });
  assert.equal(who.sent.varbits.get(T.VARBITS.fishingRod), 1);
  assert.deepEqual(pick(who, shown, "I have no more questions at this time.").said, ["I have no more questions at this time.", "In that case, farewell."]);

  // Asking again before catching anything: the transcript's "not successful yet" reply.
  shown = pick(who, topicsOf(who), T.TOPIC.rod);
  assert.ok(shown.said.some((line) => line.startsWith("Alas, I do not sense that you have been successful")));

  hooks.objects.get("Barbarian bed").Search({ player: who });
  assert.deepEqual(read(who).said, [T.ROD_TAKEN]);
  assert.equal(who.inv.contains(core.ItemIdentifiers.BARBARIAN_ROD), true);
  hooks.objects.get("Barbarian bed").Search({ player: who });
  const again = read(who);
  assert.deepEqual(again.options, ["Take another.", "Don't take any more."]);

  T.caughtFish({ player: who, itemId: obj("raw_trout") });
  assert.equal(stages(who).fishingRod, 1, "an ordinary trout is not a leaping fish");
  T.caughtFish({ player: who, itemId: core.ItemIdentifiers.LEAPING_TROUT });
  assert.equal(stages(who).fishingRod, 2);
  assert.deepEqual(read(who).said, [T.LEARNED]);

  shown = topicsOf(who);
  assert.deepEqual(shown.options, [T.TOPIC.harpoon, T.TOPIC.rodDone, T.TOPIC.firemaking, T.TOPIC.farming, T.TOPIC.leave]);
  pick(who, shown, T.TOPIC.rodDone);
  assert.equal(stages(who).fishingRod, 3);
  assert.deepEqual(topicsOf(who).options, [T.TOPIC.harpoon, T.TOPIC.herblore, T.TOPIC.firemaking, T.TOPIC.farming, T.TOPIC.leave]);
});

test("barehanded fishing waits for Otto's harpoon lesson; a barehanded catch completes it", () => {
  const who = player();
  const allowed = () => {
    const request = { player: who, allowed: null };
    api.emitCustomEvent("fishing:barehand-unlocked", request);
    return request.allowed;
  };
  assert.equal(allowed(), false, "untaught: no barehanded fishing");

  // The chat closed part-way through the lesson (rsprox 237/01149 sets brut_fishing_s only at its end): nothing set.
  let shown = topicsOf(who);
  who.chain = null;
  shown.menu.execute(shown.options.indexOf(T.TOPIC.harpoon) + 1);
  assert.ok(who.chain, "the lesson started");
  who.chain = null;
  assert.equal(T.state(who).harpoon, 0);
  assert.equal(who.sent.varbits.get(T.VARBITS.harpoon) ?? 0, 0);
  assert.equal(allowed(), false, "a lesson left part-way unlocks nothing");

  shown = pick(who, topicsOf(who), T.TOPIC.harpoon);
  assert.ok(shown.said.includes("You must catch fish which are usually harpooned, without a harpoon. You will be using your skill and strength."));
  assert.equal(T.state(who).harpoon, 1);
  assert.equal(who.sent.varbits.get(T.VARBITS.harpoon), 1);
  assert.equal(allowed(), true, "set the task: barehanded fishing opens");

  // Asking again before a catch: the transcript's encouragement.
  shown = pick(who, topicsOf(who), T.TOPIC.harpoon);
  assert.ok(shown.said.includes("I see you need encouragement in learning the ways of fishing without a harpoon."));
  assert.equal(T.state(who).harpoon, 1);

  api.emitCustomEvent("fishing:success", { player: who, itemId: core.ItemIdentifiers.RAW_TUNA, barehand: false });
  assert.equal(T.state(who).harpoon, 1, "a harpooned tuna does not count");
  api.emitCustomEvent("fishing:success", { player: who, itemId: core.ItemIdentifiers.RAW_TUNA, barehand: true });
  assert.equal(T.state(who).harpoon, 2);
  assert.deepEqual(read(who).said, [T.LEARNED], "the recorded mesbox");
  api.emitCustomEvent("fishing:success", { player: who, itemId: core.ItemIdentifiers.RAW_TUNA, barehand: true });
  assert.equal(who.chain, null, "the box only once");

  // Telling Otto, closed before his last reply: still to tell.
  shown = topicsOf(who);
  who.chain = null;
  shown.menu.execute(shown.options.indexOf(T.TOPIC.harpoonDone) + 1);
  who.chain = null;
  assert.equal(T.state(who).harpoon, 2);

  shown = topicsOf(who);
  assert.deepEqual(shown.options, [T.TOPIC.harpoonDone, T.TOPIC.rod, T.TOPIC.firemaking, T.TOPIC.farming, T.TOPIC.leave]);
  shown = pick(who, shown, T.TOPIC.harpoonDone);
  assert.ok(shown.said.includes("I sense you have more understanding of harpoons through your studies."));
  assert.equal(T.state(who).harpoon, 3);
  assert.equal(who.sent.varbits.get(T.VARBITS.harpoon), 3);
  assert.equal(allowed(), true);
  assert.deepEqual(topicsOf(who).options, [T.TOPIC.rod, T.TOPIC.firemaking, T.TOPIC.farming, T.TOPIC.leave]);
});

// Normal-world rsprox 243/923998 (world 532): brut_miniquest 9613 is 1 at login with the rod section
// at 2, and rises by one on the tick each section goes 2 to 3 (harpoon at tick 1268: 3 to 4).
// Finished accounts log in at 10 with all nine sections at 3 (e.g. 239/00002).
test("brut_miniquest counts every section told to Otto, the Farming two included", () => {
  const who = player();
  const miniquest = () => who.sent.varbits.get(T.MINIQUEST_VARBIT);
  T.loggedIn({ player: who });
  assert.equal(miniquest(), 0, "untouched: 0");

  who.setAttribute(T.STATE_ATTRIBUTE, { fishingRod: T.DONE, herblore: T.TOLD, harpoon: T.DONE });
  T.loggedIn({ player: who });
  assert.equal(miniquest(), 2, "begun, herblore told");

  const shown = pick(who, topicsOf(who), T.TOPIC.harpoonDone);
  assert.ok(shown.said.includes("I sense you have more understanding of harpoons through your studies."));
  assert.equal(who.sent.varbits.get(T.VARBITS.harpoon), 3);
  assert.equal(miniquest(), 3, "the harpoon section told: one more");

  who.setAttribute("farming:state", { barbarian: { planting: 3, smashing: 1, autoSmash: true } });
  api.emitCustomEvent("barbarian-training:farming-stage", { player: who });
  assert.equal(miniquest(), 4, "Farming's planting section told");

  who.setAttribute("farming:state", { barbarian: { planting: 3, smashing: 3, autoSmash: true } });
  who.setAttribute(T.STATE_ATTRIBUTE, Object.fromEntries(Object.keys(T.VARBITS).map((section) => [section, T.TOLD])));
  T.loggedIn({ player: who });
  assert.equal(miniquest(), 10, "all nine told: 10 at login");

  const farmingFirst = player();
  farmingFirst.setAttribute("farming:state", { barbarian: { planting: 1, smashing: 0, autoSmash: false } });
  api.emitCustomEvent("barbarian-training:farming-stage", { player: farmingFirst });
  assert.equal(farmingFirst.sent.varbits.get(T.MINIQUEST_VARBIT), 1, "begun with Farming: 1");
});

// Normal-world rsprox 243/920851 tick 215 (and 242/920531): brut_miniquest 0 to 1 as Otto's
// first-time "These secrets must, however, wait until you have mastered the basics." opens.
test("Otto's first-time introduction sets brut_miniquest to 1, and it stays 1 with no section begun", () => {
  const who = player();
  const miniquest = () => who.sent.varbits.get(T.MINIQUEST_VARBIT) ?? 0;
  const definition = core.NpcDefinition.forId(core.NpcIdentifiers.OTTO_GODBLESSED);
  const event = () => ({ player: who, npc: otto, npcId: core.NpcIdentifiers.OTTO_GODBLESSED, definition, clickType: 1, handled: false });
  const open = () => { const e = event(); for (const handler of hooks.before) handler(e); return read(who); };

  let shown = open();
  assert.deepEqual(shown.said, [INTRO_OPENING]);
  assert.deepEqual(shown.options, [T.INTRO.youThinkSo, T.INTRO.whoAreYou, T.INTRO.notRelated, T.INTRO.tooBusy]);
  shown = pick(who, shown, T.INTRO.tooBusy);
  assert.deepEqual(shown.said, [T.INTRO.tooBusy, "Well then, we will talk when you learn to be less impetuous."]);
  assert.equal(miniquest(), 0, "turned away: still 0");
  shown = pick(who, open(), T.INTRO.notRelated);
  assert.deepEqual(shown.said, [T.INTRO.notRelated, "Your scepticism will be your loss."]);
  assert.equal(miniquest(), 0, "sceptical: still 0");

  shown = open();
  shown = pick(who, shown, T.INTRO.whoAreYou);
  // Wiki transcript; Leagues VI rsprox 237/01149 tick 8673 shows the same menu (corroboration only).
  assert.deepEqual(shown.options, [T.INTRO.youThinkSo, T.INTRO.notRelated]);
  const refused = pick(who, shown, T.INTRO.notRelated);
  assert.deepEqual(refused.said, [T.INTRO.notRelated, "Your scepticism will be your loss."]);
  assert.equal(refused.options, null);
  assert.equal(miniquest(), 0, "refused after \"Who are you...\": still 0");
  shown = pick(who, open(), T.INTRO.whoAreYou);
  // Closed before the last line: not yet.
  who.chain = null;
  shown.menu.execute(1);
  const chain = who.chain;
  who.chain = null;
  assert.ok(chain, "the introduction started");
  assert.equal(miniquest(), 0, "left before \"These secrets must...\": still 0");

  shown = pick(who, open(), T.INTRO.youThinkSo);
  assert.equal(shown.said.at(-1), "These secrets must, however, wait until you have mastered the basics.");
  assert.equal(miniquest(), 1, "set as the line opens");
  assert.deepEqual(shown.options, [T.TOPIC.harpoon, T.TOPIC.rod, T.TOPIC.firemaking, T.TOPIC.farming, T.TOPIC.leave]);
  pick(who, shown, T.TOPIC.leave);

  T.loggedIn({ player: who });
  assert.equal(miniquest(), 1, "no section begun: 1 at login");
  assert.deepEqual(talk(who).said, ["Good day to you, hearty warrior! May the spirits guide you."], "the introduction only once");
});

test("a full inventory leaves the rod under the bed", () => {
  const who = player(Array(28).fill("coins"));
  hooks.objects.get("Barbarian bed").Search({ player: who });
  assert.deepEqual(read(who).said, [T.ROD_NO_SPACE]);
});

test("Herblore: Otto asks for an attack mix, takes it, and every mix is learned", () => {
  const who = player(["2dose1attack", "brut_roe", "2doserangerspotion", "brut_caviar", "2doserangerspotion", "brut_caviar"]);
  T.setStage(who, "fishingRod", 3);

  // Untaught, roe and caviar mix nothing.
  assert.equal(use(who, "brut_roe", "2dose1attack"), true);
  assert.deepEqual(who.sent.messages, ["Nothing interesting happens."]);
  assert.equal(who.inv.count("brutal_2dose1attack"), 0);
  who.sent.messages.length = 0;

  pick(who, topicsOf(who), T.TOPIC.herblore);
  assert.equal(stages(who).herblore, 1);
  assert.equal(who.sent.varbits.get(T.VARBITS.herblore), 1);

  // Asked for: the attack mix, as recorded, and the "learned more" box. Other mixes wait.
  assert.equal(use(who, "brut_roe", "2dose1attack"), true);
  assert.equal(who.inv.count("brutal_2dose1attack"), 1);
  assert.deepEqual(who.sent.spam, ["You combine your potion with the fish eggs."]);
  assert.equal(who.sent.xp, 8);
  assert.deepEqual(read(who).said, [T.LEARNED]);
  assert.equal(stages(who).herblore, 2);
  assert.equal(use(who, "brut_caviar", "2doserangerspotion"), true);
  assert.equal(who.inv.count("brutal_2doserangerspotion"), 0);

  let shown = topicsOf(who);
  assert.deepEqual(shown.options, [T.TOPIC.harpoon, T.TOPIC.herbloreDone, T.TOPIC.firemaking, T.TOPIC.farming, T.TOPIC.leave]);
  shown = pick(who, shown, T.TOPIC.herbloreDone);
  assert.ok(shown.said.includes("I will take that off your hands now. I will say no more than that I am eternally grateful."));
  assert.equal(who.inv.count("brutal_2dose1attack"), 0);
  assert.equal(stages(who).herblore, 3);
  assert.equal(who.sent.varbits.get(T.VARBITS.herblore), 3);
  assert.deepEqual(topicsOf(who).options, [T.TOPIC.harpoon, T.TOPIC.firemaking, T.TOPIC.farming, T.TOPIC.leave]);

  // Learned: the ranging mix at 80 Herblore (Wiki), 54 XP, and "herblore:made" for Sherlock.
  who.level = 79;
  who.sent.messages.length = 0;
  use(who, "brut_caviar", "2doserangerspotion");
  assert.deepEqual(who.sent.messages, []);
  assert.match(JSON.stringify(who.chain, (key, value) => value instanceof Map ? [...value.values()] : value), /"You need a Herblore level of 80 to combine those\."/);
  who.level = 80;
  who.sent.xp = 0;
  assert.equal(use(who, "2doserangerspotion", "brut_caviar"), true);
  assert.equal(who.inv.count("brutal_2doserangerspotion"), 1);
  assert.equal(who.inv.count("2doserangerspotion"), 1, "one at a time");
  assert.equal(who.sent.xp, 54);
  assert.deepEqual(who.sent.made, [core.ItemIdentifiers.ATTACK_MIX_2_, core.ItemIdentifiers.RANGING_MIX_2_]);
});

test("the attack mix hand-in needs the mix carried", () => {
  const who = player();
  T.setStage(who, "fishingRod", 3);
  T.setStage(who, "herblore", 2);
  const shown = topicsOf(who);
  assert.deepEqual(shown.options, [T.TOPIC.harpoon, T.TOPIC.herblore, T.TOPIC.firemaking, T.TOPIC.farming, T.TOPIC.leave]);
  assert.ok(pick(who, shown, T.TOPIC.herblore).said.includes("Do you have my potion?"));
  assert.equal(stages(who).herblore, 2);
});

test("roe makes only the mixes up to the restore mix; caviar makes them all", () => {
  const who = player(["2dose1energy", "brut_roe", "2dose1energy", "brut_caviar"], 99);
  T.setStage(who, "herblore", 3);
  assert.equal(use(who, "brut_roe", "2dose1energy"), false, "no roe recipe for the energy mix");
  assert.equal(use(who, "brut_caviar", "2dose1energy"), true);
  assert.equal(who.inv.count("brutal_2dose1energy"), 1);
});

test("a saved stage outside the varbit's range loads as not started", () => {
  const who = player();
  who.setAttribute(T.STATE_ATTRIBUTE, { fishingRod: 7, herblore: "3" });
  assert.deepEqual(stages(who), { fishingRod: 0, herblore: 0 });
});

test("Otto out of reach: the topic closes the chatbox and the stage stays put", () => {
  const who = player();
  T.setStage(who, "fishingRod", 2);
  const shown = topicsOf(who);
  who.getLocation = () => ({ isWithinDistance: () => false });
  assert.deepEqual(pick(who, shown, T.TOPIC.rodDone).said, []);
  assert.equal(stages(who).fishingRod, 2);
});

test("Otto takes only an attack mix that keeps no restriction", () => {
  const who = player(["brutal_2dose1attack"]);
  who.inv.getItems()[0].setMetaValue(core.Item.UNTRADEABLE_META, true);
  T.setStage(who, "fishingRod", 3);
  T.setStage(who, "herblore", 2);
  assert.deepEqual(topicsOf(who).options, [T.TOPIC.harpoon, T.TOPIC.herblore, T.TOPIC.firemaking, T.TOPIC.farming, T.TOPIC.leave]);
  who.inv.addItem(new core.Item(obj("brutal_2dose1attack"), 1));
  pick(who, topicsOf(who), T.TOPIC.herbloreDone);
  assert.equal(stages(who).herblore, 3);
  assert.equal(who.inv.count("brutal_2dose1attack"), 1);
  assert.equal(who.inv.getItems()[0].getMetaValue(core.Item.UNTRADEABLE_META), true, "the restricted copy stays");
});

test("bow firemaking publishes brut_fire, and Otto's pyre ship talk opens the Ancient Cavern whirlpool", () => {
  const who = player();
  const varbit = (id) => who.sent.varbits.get(id) ?? 0;
  assert.deepEqual(Object.fromEntries(Object.entries(T.VARBITS)), { harpoon: 3757, fishingRod: 3758, firemaking: 3759, herblore: 3761, spear: 3762, hasta: 3763, pyreShips: 3764 });

  let shown = pick(who, topicsOf(who), T.TOPIC.firemaking);
  assert.equal(varbit(T.VARBITS.firemaking), 1);

  // Not an oak-log bow fire: nothing changes.
  api.emitCustomEvent("firemaking:success", { player: who, itemId: core.ItemIdentifiers.LOGS, bow: true });
  api.emitCustomEvent("firemaking:success", { player: who, itemId: core.ItemIdentifiers.OAK_LOGS, bow: false });
  assert.equal(varbit(T.VARBITS.firemaking), 1);
  api.emitCustomEvent("firemaking:success", { player: who, itemId: core.ItemIdentifiers.OAK_LOGS, bow: true });
  assert.equal(varbit(T.VARBITS.firemaking), 2);

  shown = topicsOf(who);
  assert.ok(shown.options.includes(T.TOPIC.firemakingDone));
  assert.ok(!shown.options.includes(T.TOPIC.pyreShips), "pyre ships come after Otto acknowledges the fire");
  shown = pick(who, shown, T.TOPIC.firemakingDone);
  assert.equal(varbit(T.VARBITS.firemaking), 3);
  assert.equal(varbit(T.VARBITS.pyreShips), 0, "the whirlpool is still shut");

  // "I seek more knowledge." now offers the pyre ship question, whose reply names the whirlpool.
  shown = pick(who, shown, "I seek more knowledge.");
  assert.ok(shown.options.includes(T.TOPIC.pyreShips));
  assert.ok(!shown.options.includes(T.TOPIC.firemakingDone));
  shown = pick(who, shown, T.TOPIC.pyreShips);
  assert.ok(shown.said.some((line) => line.startsWith("Dive into the whirlpool")));
  assert.equal(varbit(T.VARBITS.pyreShips), 1);
  // It stays on offer and replays the explanation, leaving the varbit at 1.
  shown = pick(who, topicsOf(who), T.TOPIC.pyreShips);
  assert.ok(shown.said.some((line) => line.startsWith("Dive into the whirlpool")));
  assert.equal(varbit(T.VARBITS.pyreShips), 1);

  // A ship of mangled bones is no barbarian hero's: nothing. Chewed bones make it 2 (any logs).
  api.emitCustomEvent("barbarian-pyre:built", { player: who, logsId: core.ItemIdentifiers.OAK_LOGS, bonesId: core.ItemIdentifiers.MANGLED_BONES });
  assert.equal(varbit(T.VARBITS.pyreShips), 1);
  api.emitCustomEvent("barbarian-pyre:built", { player: who, logsId: core.ItemIdentifiers.OAK_LOGS, bonesId: core.ItemIdentifiers.CHEWED_BONES });
  assert.equal(varbit(T.VARBITS.pyreShips), 2);
  shown = topicsOf(who);
  assert.ok(shown.options.includes(T.TOPIC.pyreShipDone));
  assert.ok(!shown.options.includes(T.TOPIC.pyreShips), "the ship told of in its place");
  shown = pick(who, shown, T.TOPIC.pyreShipDone);
  assert.deepEqual(shown.said.slice(0, 2), ["I've created a pyre ship!", "Hail to you, saviour of my ancestors. The spirits herald your presence with a spectral fanfare."]);
  assert.ok(shown.said.at(-1).startsWith("On this great day you have my eternal thanks."), "other sections are open, so the training is not done (rsprox 224/01533 tick 131)");
  assert.equal(varbit(T.VARBITS.pyreShips), 3);
  assert.equal(T.state(who).pyreShips, 3, "saved");
  // Told: neither is on offer (rsprox 224/01533 tick 138), and a later chewed-bones ship changes nothing.
  shown = topicsOf(who);
  assert.ok(!shown.options.includes(T.TOPIC.pyreShips) && !shown.options.includes(T.TOPIC.pyreShipDone));
  api.emitCustomEvent("barbarian-pyre:built", { player: who, logsId: core.ItemIdentifiers.LOGS, bonesId: core.ItemIdentifiers.CHEWED_BONES });
  assert.equal(varbit(T.VARBITS.pyreShips), 3);

  // Chewed bones before Otto's explanation do not count.
  const early = player();
  api.emitCustomEvent("barbarian-pyre:built", { player: early, logsId: core.ItemIdentifiers.LOGS, bonesId: core.ItemIdentifiers.CHEWED_BONES });
  assert.equal(T.state(early).pyreShips, 0);

  // The whirlpool (Whirlpool.BarbarianTraining) leads into the Ancient Cavern once Otto has explained pyre ships, and
  // until then sweeps the player down the river (Wiki, Transcript:Whirlpool (Baxtorian Falls); rsprox 1149 t9097-9122).
  assert.equal(T.WHIRLPOOL_TRAINING.taught(who), true, "after the pyre-ship explanation the dive reaches the cavern");
  assert.equal(T.WHIRLPOOL_TRAINING.taught(early), false, "before it, down the river");
});

test("All Settings' Make-X barbarian potions: off mixes one at a time, on offers the Make-X menu", () => {
  for (const on of [0, 1]) {
    const who = player(["2doserangerspotion", "brut_caviar", "2doserangerspotion", "brut_caviar"], 99);
    T.setStage(who, "herblore", 3);
    const sender = who.getPacketSender();
    const menus = [];
    sender.getVarbit = (id) => who.sent.varbits.get(id) ?? 0;
    sender.sendCreationMenu = (menu) => { menus.push(menu); return sender; };
    sender.sendVarbit(core.CacheDefinitions.getVarbitId("settings_barbarian_potion_makex"), on);
    assert.equal(use(who, "brut_caviar", "2doserangerspotion"), true);
    assert.equal(menus.length, on, on ? "the Make-X menu" : "no menu");
    assert.equal(who.inv.count("brutal_2doserangerspotion"), on ? 0 : 1, on ? "nothing made until the menu is answered" : "one made at once");
  }
});

test("no menu of Otto's has more than five options", () => {
  const within = (options, label) => assert.ok(options.length <= 5 && options.length > 0, `${label}: ${JSON.stringify(options)}`);
  const newbie = player();
  const fresh = talk(newbie);
  within(fresh.options, "early training");
  assert.deepEqual(fresh.options, [T.TOPIC.harpoon, T.TOPIC.rod, T.TOPIC.firemaking, T.TOPIC.farming, T.TOPIC.leave]);
  const trained = player();
  T.setStage(trained, "pyreShips", 1);
  const later = talk(trained);
  assert.deepEqual(later.options, [T.TOPIC.training, NOTES, SPIRITS, T.TOPIC.leave]);
  within(pick(trained, later, T.TOPIC.training).options, "training");

  const withNotes = player([core.ItemIdentifiers.MY_NOTES]);
  T.setStage(withNotes, "pyreShips", 1);
  const holding = talk(withNotes);
  within(holding.options, "notes already held");
  assert.ok(!holding.options.includes(NOTES));

  const noSpace = player(Array(28).fill("coins"));
  T.setStage(noSpace, "pyreShips", 1);
  const full = talk(noSpace);
  within(full.options, "full inventory");
  assert.ok(!full.options.includes(NOTES));

  const hasta = player([core.ItemIdentifiers.BROKEN_DRAGON_HASTA]);
  const services = talk(hasta);
  within(services.options, "hastae offered");
  assert.deepEqual(services.options, [T.TOPIC.training, "Can you help me with hastae?", T.TOPIC.leave]);
  within(pick(hasta, services, "Can you help me with hastae?").options, "hastae services");

  const talkTo = { npc: otto, npcId: core.NpcIdentifiers.OTTO_GODBLESSED, event: {} };
  for (const harpoon of [0, 1, 2, 3]) {
    for (const firemaking of [0, 1, 2, 3]) {
      for (const fishingRod of [0, 1, 2, 3]) {
        for (const herblore of [0, 1, 2, 3]) {
          for (const spear of [0, 1, 2, 3]) {
            for (const hastaStage of [0, 1, 2, 3]) {
              for (const pyreShips of [0, 1, 2, 3]) {
                const sample = player();
                sample.setAttribute(T.STATE_ATTRIBUTE, { harpoon, firemaking, fishingRod, herblore, spear, hasta: hastaStage, pyreShips });
                const lines = T.topics(sample, talkTo).map(([text]) => text);
                within(lines, JSON.stringify({ harpoon, firemaking, fishingRod, herblore, spear, hasta: hastaStage, pyreShips }));
              }
            }
          }
        }
      }
    }
  }
});
