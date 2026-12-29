// Run after `yarn build`: node --test tests/perilous-moons-lost-talismans.test.cjs
//
// Perilous Moons: a player who loses an enchanted talisman (stage 16) gets it back from
// Nahta, and one who loses an infused talisman (stages 17-18) gets it back from the
// Blacksmith. The quest dialogue already has both reclaim conversations; the variant
// picker has to open them. Real plugin, fake API and player as in remaining-perilous-landings.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { DialogueManager } = require("../dist/game/model/dialogues/DialogueManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const runtime = require("../plugins/quests/QuestRuntime");
const core = PluginManager.getCoreApi();

const NAHTA = 13036;
const BLACKSMITH = 13038;
const ITEMS = {
  ENCHANTED_WATER: 28964,
  ENCHANTED_EARTH: 28965,
  INFUSED_WATER: 28966,
  INFUSED_EARTH: 28967,
};
const V = {
  NAHTA_AGAIN: "remnants-of-the-old-ones-using-a-water-or-earth-talisman-on-nahta-talking-to-nahta-again",
  NAHTA_RECLAIM: "remnants-of-the-old-ones-using-a-water-or-earth-talisman-on-nahta-reclaming-enchanted-talismans",
  BLACKSMITH_AGAIN: "remnants-of-the-old-ones-using-an-enchanted-talisman-on-the-blacksmith-talking-to-the-blacksmith-again",
  BLACKSMITH_RECLAIM: "remnants-of-the-old-ones-using-an-enchanted-talisman-on-the-blacksmith-reclaming-infused-talismans",
};
let next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
});

function harness() {
  const hooks = {}, events = {}, tasks = [], npcs = [];
  const api = new Proxy({ core: { ...core, Bank: { owns: (p, id) => p.getInventory().getAmount(id) > 0 || p.banked.has(id) }, World: { ...core.World, getNpcsNear: () => npcs }, TaskManager: {
    submit(task) { task.setRunning?.(true); tasks.push(task); }, cancelTasks(key) { tasks.filter(t => t.key === key).forEach(t => t.stop?.()); },
  }, ObjectManager: { register: () => {}, deregister: () => {} } },
    getObjectManager: () => ({ register: () => {}, deregister: () => {} }),
    getItemOnGroundManager: () => ({ registerLocation: () => {} }),
    persistAttribute() {}, onCustomEvent(k, fn) { (events[k] ??= []).push(fn); },
    emitCustomEvent(k, e) { for (const fn of events[k] ?? []) fn(e); },
  }, { get: (t, k) => t[k] ?? ((...args) => (hooks[k] ??= []).push(args.find(x => typeof x === "function"))) });
  require("../plugins/quests/quests/PerilousMoons.Quest")(api);
  return { hooks, events, quest: runtime.getRegisteredQuests().at(-1) };
}

function player(items = []) {
  const attrs = new Map(), counts = new Map();
  for (const id of items) counts.set(id, (counts.get(id) ?? 0) + 1);
  let loc = new core.Location(1428, 9565, 1);
  const inv = {
    getAmount: id => counts.get(id) ?? 0,
    getFreeSlots: () => p.free,
    adds(id, n) { counts.set(id, (counts.get(id) ?? 0) + n); },
    deleteNumber(id, n) { counts.set(id, (counts.get(id) ?? 0) - n); },
  };
  const sender = new Proxy({ sendVarbit() { return sender; }, sendConfig() { return sender; }, sendInterfaceRemoval() { return sender; },
    sendString() { return sender; } }, { get: (t, k) => t[k] ?? (() => sender) });
  const p = { free: 28, attrs, banked: new Set(), getAttribute: k => attrs.get(k), setAttribute: (k, v) => attrs.set(k, v), getInventory: () => inv,
    getLocation: () => loc, moveTo: to => { loc = to; }, sendMessage() {}, getPacketSender: () => sender,
    getSkillManager: () => ({ getMaxLevel: () => 99 }), getEquipment: () => ({ get: () => null }),
    getMovementQueue: () => ({ reset() { return this; }, setBlockMovement() { return this; } }), setUntargetable() {}, isRegistered: () => true,
    getDialogueManager: () => p.manager, getIndex: () => next++, isPlayer: () => true, isNpc: () => false };
  p.manager = new DialogueManager(p);
  return p;
}

test("Nahta opens her reclaim talk when an enchanted talisman is missing at stage 16", () => {
  const h = harness();
  const variant = h.hooks.onNpcDialogueVariant[0];
  const oneLost = player([ITEMS.ENCHANTED_EARTH]);
  h.quest.setStage(oneLost, 16);
  assert.equal(variant({ npcId: NAHTA, player: oneLost }), V.NAHTA_RECLAIM, "one enchanted talisman lost");
  const bothLost = player();
  h.quest.setStage(bothLost, 16);
  assert.equal(variant({ npcId: NAHTA, player: bothLost }), V.NAHTA_RECLAIM, "both enchanted talismans lost");
  const bothHeld = player([ITEMS.ENCHANTED_WATER, ITEMS.ENCHANTED_EARTH]);
  h.quest.setStage(bothHeld, 16);
  assert.equal(variant({ npcId: NAHTA, player: bothHeld }), V.NAHTA_AGAIN, "both carried: already-attuned talk");
  const cond = h.hooks.onNpcDialogueCondition[0];
  assert.equal(cond({ stepId: "KHiyIt", player: oneLost }), true, "lost one branch");
  assert.equal(cond({ stepId: "fPyQiV", player: oneLost }), true, "water missing branch");
  assert.equal(cond({ stepId: "92EbtV", player: oneLost }), false, "earth kept branch");
  assert.equal(cond({ stepId: "M3t2CR", player: bothLost }), true, "lost both branch");
  const action = h.events["npc-dialogue:action"][0];
  action({ player: oneLost, stepId: "2ONlWM", kind: "message" });
  assert.equal(oneLost.getInventory().getAmount(ITEMS.ENCHANTED_WATER), 1, "Nahta hands back the water talisman");
});

test("the Blacksmith opens his reclaim talk when an infused talisman is missing before Eyatlalli is found", () => {
  const h = harness();
  const variant = h.hooks.onNpcDialogueVariant[0];
  for (const stage of [17, 18]) {
    const oneLost = player([ITEMS.INFUSED_EARTH]);
    h.quest.setStage(oneLost, stage);
    assert.equal(variant({ npcId: BLACKSMITH, player: oneLost }), V.BLACKSMITH_RECLAIM, `one infused talisman lost at stage ${stage}`);
  }
  const bothLost = player();
  h.quest.setStage(bothLost, 17);
  assert.equal(variant({ npcId: BLACKSMITH, player: bothLost }), V.BLACKSMITH_RECLAIM, "both infused talismans lost");
  const bothHeld = player([ITEMS.INFUSED_WATER, ITEMS.INFUSED_EARTH]);
  h.quest.setStage(bothHeld, 17);
  assert.equal(variant({ npcId: BLACKSMITH, player: bothHeld }), V.BLACKSMITH_AGAIN, "both carried: already-infused talk");
  const later = player([ITEMS.INFUSED_EARTH]);
  h.quest.setStage(later, 19);
  assert.equal(variant({ npcId: BLACKSMITH, player: later }), null, "no reclaim once Eyatlalli is found");
  const oneLost = player([ITEMS.INFUSED_EARTH]);
  h.quest.setStage(oneLost, 17);
  const cond = h.hooks.onNpcDialogueCondition[0];
  assert.equal(cond({ stepId: "ckM57u", player: oneLost }), true, "lost one branch");
  assert.equal(cond({ stepId: "XR1SXr", player: oneLost }), true, "water missing branch");
  assert.equal(cond({ stepId: "MVHjrz", player: oneLost }), false, "earth kept branch");
  assert.equal(cond({ stepId: "zYBCgw", player: bothLost }), true, "lost both branch");
  const action = h.events["npc-dialogue:action"][0];
  action({ player: oneLost, stepId: "0HnCSc", kind: "message" });
  assert.equal(oneLost.getInventory().getAmount(ITEMS.INFUSED_WATER), 1, "the Blacksmith hands back the water talisman");
});

test("a banked talisman is not lost, and nothing is handed over without room for all of them", () => {
  const h = harness();
  const variant = h.hooks.onNpcDialogueVariant[0];
  const banked = player();
  h.quest.setStage(banked, 16);
  banked.banked.add(ITEMS.ENCHANTED_WATER);
  banked.banked.add(ITEMS.ENCHANTED_EARTH);
  assert.notEqual(variant({ npcId: NAHTA, player: banked }), V.NAHTA_RECLAIM, "both are in the bank");
  const action = h.events["npc-dialogue:action"][0];
  const full = player();
  h.quest.setStage(full, 16);
  full.free = 1;
  const event = { player: full, stepId: "h81BZw", kind: "message" };
  action(event);
  assert.equal(event.end, true, "the talk ends before the hand-over line");
  assert.equal(full.getInventory().getAmount(ITEMS.ENCHANTED_WATER) + full.getInventory().getAmount(ITEMS.ENCHANTED_EARTH), 0);
});
