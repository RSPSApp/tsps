// From server/: node --test tests/qh728-q091.test.cjs (after yarn build).
// Focused Rag and Bone Man I contracts: the whole durable stage graph through
// the registered handlers, the canonical varp 714 wire mapping (cache quest DB
// row 114 completes at 4), the eight-bone cleaning hand-in on the fire, and old boiler saves.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const runtime = require('../plugins/quests/QuestRuntime');
const core = PluginManager.getCoreApi();
const noop = () => {};

const VARP = 714;
const ODD_OLD_MAN = core.NpcIdentifiers.ODD_OLD_MAN;
const FORTUNATO = core.NpcIdentifiers.FORTUNATO;
// Revision 243's map: the fire that replaced the pot-boiler (loc 14004).
const FIRE = 26185;
const FIRE_TILE = new core.Location(3360, 3505, 0);
const START_HOOK = 'quest:rag-and-bone-man-i:start';
const COMPLETE_ACTION = 'TzmM_e';

const BONES = [
  { raw: core.ItemIdentifiers.GOBLIN_SKULL, vinegar: core.ItemIdentifiers.GOBLIN_SKULL_IN_VINEGAR,
    cleaned: core.ItemIdentifiers.GOBLIN_SKULL_2, npcId: 3045, npcName: 'Goblin' },
  { raw: core.ItemIdentifiers.BEAR_RIBS, vinegar: core.ItemIdentifiers.BEAR_RIBS_IN_VINEGAR,
    cleaned: core.ItemIdentifiers.BEAR_RIBS_2, npcId: 2839, npcName: 'Black bear' },
  { raw: core.ItemIdentifiers.BIG_FROG_LEG, vinegar: core.ItemIdentifiers.BIG_FROG_LEG_IN_VINEGAR,
    cleaned: core.ItemIdentifiers.BIG_FROG_LEG_2, npcId: 8701, npcName: 'Big frog' },
  { raw: core.ItemIdentifiers.RAM_SKULL, vinegar: core.ItemIdentifiers.RAM_SKULL_IN_VINEGAR,
    cleaned: core.ItemIdentifiers.RAM_SKULL_2, npcId: 1261, npcName: 'Ram' },
  { raw: core.ItemIdentifiers.UNICORN_BONE, vinegar: core.ItemIdentifiers.UNICORN_BONE_IN_VINEGAR,
    cleaned: core.ItemIdentifiers.UNICORN_BONE_2, npcId: 2837, npcName: 'Unicorn' },
  { raw: core.ItemIdentifiers.MONKEY_PAW, vinegar: core.ItemIdentifiers.MONKEY_PAW_IN_VINEGAR,
    cleaned: core.ItemIdentifiers.MONKEY_PAW_2, npcId: 2848, npcName: 'Monkey' },
  { raw: core.ItemIdentifiers.GIANT_RAT_BONE, vinegar: core.ItemIdentifiers.GIANT_RAT_BONE_IN_VINEGAR,
    cleaned: core.ItemIdentifiers.GIANT_RAT_BONE_2, npcId: 2856, npcName: 'Giant rat' },
  { raw: core.ItemIdentifiers.GIANT_BAT_WING, vinegar: core.ItemIdentifiers.GIANT_BAT_WING_IN_VINEGAR,
    cleaned: core.ItemIdentifiers.GIANT_BAT_WING_2, npcId: 2834, npcName: 'Giant bat' },
];
const ALL_BONES = (1 << BONES.length) - 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  RegionManager.init();
  RegionManager.loadMapFiles(FIRE_TILE.getX(), FIRE_TILE.getY());
  require('../plugins/skills/cooking/Common.Cooking').init({ core, emitCustomEvent: noop });
});

function makePlayer() {
  const attrs = new Map();
  const items = new Map();
  const messages = [];
  const xp = new Map();
  const calls = [];
  const varbits = new Map();
  const inventory = {
    getAmount: id => items.get(id) ?? 0,
    contains: id => (items.get(id) ?? 0) > 0,
    adds: (id, amount = 1) => { items.set(id, (items.get(id) ?? 0) + amount); return true; },
    deleteNumber: (id, amount = 1) => {
      items.set(id, Math.max(0, (items.get(id) ?? 0) - amount));
      if ((items.get(id) ?? 0) === 0) items.delete(id);
      return true;
    },
    getFreeSlots: () => 28 - [...items.values()].filter(amount => amount > 0).length,
    isFull: () => inventory.getFreeSlots() <= 0,
    getItems: () => [...items.entries()].filter(([, amount]) => amount > 0)
      .map(([id, amount]) => ({ getId: () => id, getAmount: () => amount })),
  };
  const sender = {
    sendConfig: (id, value) => calls.push(['sendConfig', id, value]),
    sendVarbit: (id, value) => { calls.push(['sendVarbit', id, value]); varbits.set(id, value); },
    getVarbit: id => varbits.get(id) ?? 0,
    getVarp: () => 0,
  };
  const proxy = new Proxy(sender, {
    get: (target, prop) => target[prop] ?? ((...args) => { calls.push([String(prop), ...args]); return proxy; }),
  });
  const p = {
    attrs, items, messages, xp, calls, varbits,
    getAttribute: key => attrs.get(key),
    setAttribute: (key, value) => attrs.set(key, value),
    getInventory: () => inventory,
    getSkillManager: () => ({
      addExperiences: (skill, amount) => xp.set(skill, (xp.get(skill) ?? 0) + amount),
    }),
    getUsername: () => 'ragbone1-test',
    getHitpoints: () => 10,
    getPacketSender: () => proxy,
    getDialogueManager: () => ({ isActive: () => false, startDialogues: noop, reset: noop }),
    getLocation: () => p.location ?? new core.Location(3361, 3505, 0),
    isRegistered: () => true,
    isPlayer: () => true,
    sendMessage: text => messages.push(text),
    performAnimation: noop,
    lastConfig: id => {
      for (let i = calls.length - 1; i >= 0; i--) {
        if (calls[i][0] === 'sendConfig' && calls[i][1] === id) return calls[i][2];
      }
      return undefined;
    },
  };
  return p;
}

function harness() {
  const variants = [];
  const custom = {};
  const npcDeath = [];
  const logins = [];
  const itemOnItem = [];
  const itemOnObject = [];
  const objectInteraction = {};
  const shops = [];
  const ground = [];
  const loops = [];
  class ImmediateCountdownTask {
    constructor(_player, ticks, run) { this.ticks = ticks; this.run = run; }
    execute() { this.run(); }
  }
  const testCore = {
    ...core,
    CountdownTask: ImmediateCountdownTask,
    TaskManager: { submit: task => task instanceof ImmediateCountdownTask ? task.execute() : (task.setRunning(true), loops.push(task)) },
    ShopManager: { open: (player, id) => shops.push([player, id]) },
  };
  const api = new Proxy({
    core: testCore,
    persistAttribute: noop,
    onNpcDialogueVariant: handler => variants.push(handler),
    onCustomEvent: (key, handler) => (custom[key] ??= []).push(handler),
    emitCustomEvent: (key, event) => (custom[key] ?? []).forEach(handler => handler(event)),
    onItemOnItem: handler => itemOnItem.push(handler),
    onItemOnObject: handler => itemOnObject.push(handler),
    onObjectInteraction: (name, options) => { objectInteraction[name] = options; },
    onNpcDeath: handler => npcDeath.push(handler),
    onPlayerLogin: handler => logins.push(handler),
    getItemOnGroundManager: () => ({
      registerLocation: (_player, item, location) => ground.push([item.getId?.() ?? item.id, location]),
    }),
  }, { get: (target, key) => target[key] ?? noop });
  require('../plugins/quests/quests/RagAndBoneManI.Quest')(api);
  const quest = runtime.getRegisteredQuests().findLast(entry => entry.key === 'rag_and_bone_man_i');
  return {
    api, quest, variants, custom, npcDeath, logins, itemOnItem, itemOnObject, objectInteraction,
    shops, ground,
    tick: (count = 1) => { for (let i = 0; i < count; i++) for (const task of loops) if (task.isRunning()) task.tick(); },
    cleaning: () => loops.some(task => task.isRunning()),
    variant: player => variants[0]({ player, npcId: ODD_OLD_MAN }),
    start: player => (custom['npc-dialogue:hook'][0])({ player, npcId: ODD_OLD_MAN, hook: START_HOOK }),
    line: (player, text) => (custom['npc-dialogue:line'][0])({ player, npcId: ODD_OLD_MAN, text }),
    questItem: (player, itemId) => {
      const event = { player, itemId, allowed: undefined };
      (custom['npc-drops:quest-item'] ?? []).forEach(handler => handler(event));
      return event;
    },
    action: (player, stepId) => {
      const event = { player, npcId: ODD_OLD_MAN, stepId, handled: false, end: false };
      (custom['npc-dialogue:action'][0])(event);
      return event;
    },
  };
}

function useOnFire(player, itemId) {
  const object = core.MapObjects.get(FIRE, FIRE_TILE, null);
  assert.ok(object, 'the revision 243 map has a fire where the pot-boiler was');
  return { player, object, objectId: FIRE, itemId, location: FIRE_TILE, handled: false };
}

test('fresh stage 0, decline and accept follow the start contract on wire 1', () => {
  const h = harness();
  const p = makePlayer();
  assert.equal(h.variant(p), 'starting-off');
  (h.custom['npc-dialogue:choice'][0])({ player: p, npcId: ODD_OLD_MAN, option: 'No' });
  assert.equal(p.getAttribute('quest.rag_and_bone_man_i.declined'), 1);
  assert.equal(h.variant(p), 'starting-off-after-initally-declining-the-quest');

  h.start(p);
  assert.equal(h.quest.getStage(p), 1);
  assert.equal(p.lastConfig(VARP), 1);
  assert.equal(p.getAttribute('quest.rag_and_bone_man_i.declined'), 0);
  h.start(p);
  assert.equal(h.quest.getStage(p), 1);
});

test('revision 243: the start reaches the quest through the named variant 16895, the id interactions carry', () => {
  // 1259 is a nameless multinpc on varbit 16877 since revision 243; NPC.getContentId gives its child.
  const variant = core.NpcIdentifiers.ODD_OLD_MAN_2;
  assert.equal(variant, 16895);
  const h = harness();
  const p = makePlayer();
  assert.equal(h.variants[0]({ player: p, npcId: variant }), 'starting-off');
  (h.custom['npc-dialogue:choice'][0])({ player: p, npcId: variant, option: 'No' });
  assert.equal(p.getAttribute('quest.rag_and_bone_man_i.declined'), 1);
  (h.custom['npc-dialogue:hook'][0])({ player: p, npcId: variant, hook: START_HOOK });
  assert.equal(h.quest.getStage(p), 1);
  assert.equal(p.lastConfig(VARP), 1);
});

test('mandatory route: eight drops, vinegar, cleaning on the fire, hand-in and completion on wire 4', () => {
  const h = harness();
  const p = makePlayer();
  h.start(p);
  assert.equal(h.quest.getStage(p), 1);

  assert.equal(h.variant(p), 'before-having-any-bones');
  assert.equal(h.variants[0]({ player: p, npcId: FORTUNATO }), 'getting-the-vinegar');
  assert.equal(h.variants[0]({ player: p, npcId: FORTUNATO }), 'getting-the-vinegar-need-more-vinegar');
  (h.custom['npc-dialogue:action'][0])({
    player: p, npcId: FORTUNATO, stepId: 'gW205J', handled: false, end: false,
  });
  assert.deepEqual(h.shops, [[p, 1383]]);

  // Fixture: bought eight jugs and brought eight pots, as the helper setup asks.
  p.items.set(core.ItemIdentifiers.JUG_OF_VINEGAR, 8);
  p.items.set(core.ItemIdentifiers.POT, 8);
  for (let i = 0; i < 8; i++) {
    const event = { player: p, usedItemId: core.ItemIdentifiers.JUG_OF_VINEGAR, usedWithItemId: core.ItemIdentifiers.POT, handled: false };
    h.itemOnItem[0](event);
    assert.equal(event.handled, true);
  }
  assert.equal(p.items.get(core.ItemIdentifiers.POT_OF_VINEGAR), 8);
  // Recording 923124 (rev 243): the pour is a filtered (spam) message on the click's tick.
  const typed = () => p.calls.filter(c => c[0] === 'sendTypedMessage').map(c => [c[1], c[2]]);
  assert.deepEqual(typed(), Array(8).fill([core.ChatType.SPAM, 'You pour some vinegar into the pot.']));
  const sounds = () => p.calls.filter(c => c[0] === 'sendSound').map(c => c.slice(1));
  assert.deepEqual(sounds(), Array(8).fill([1737, 1, 0]), 'rag_pour_vinegar on each pour');
  assert.equal(p.items.get(core.ItemIdentifiers.JUG_OF_VINEGAR) ?? 0, 0);
  assert.equal(p.items.get(core.ItemIdentifiers.POT) ?? 0, 0);

  // Every helper monster is a real cache name; its bone row is quest-conditioned and this
  // plugin allows it only while the quest still needs that species.
  for (const bone of BONES) {
    assert.equal(core.NpcDefinition.forId(bone.npcId).getName(), bone.npcName);
    const drop = h.questItem(p, bone.raw);
    assert.equal(drop.allowed, true);
    assert.equal(h.questItem(p, bone.vinegar).allowed, undefined, 'only the raw bone row is gated');
    p.items.set(bone.raw, 1);
    h.itemOnItem[0]({
      player: p, usedItemId: bone.raw, usedWithItemId: core.ItemIdentifiers.POT_OF_VINEGAR, handled: false,
    });
    assert.equal(p.items.get(bone.raw) ?? 0, 0);
    assert.equal(p.items.get(bone.vinegar), 1);
    // Recording 923124: "You add the <item name> to the pot of vinegar." as spam, e.g. "giant rat bone".
    const itemName = core.ItemDefinition.forId(bone.raw).getName().toLowerCase();
    assert.deepEqual(typed().at(-1), [core.ChatType.SPAM, `You add the ${itemName} to the pot of vinegar.`]);
  }
  assert.equal(typed().length, 16);
  assert.deepEqual(sounds().slice(8), Array(8).fill([1741, 1, 0]), 'rag_put_in_pot on each bone');
  assert.equal(p.items.get(core.ItemIdentifiers.POT_OF_VINEGAR) ?? 0, 0);

  const event = useOnFire(p, BONES[3].vinegar);
  h.itemOnObject[0](event);
  assert.equal(event.handled, true);
  h.tick(2);
  assert.equal(p.items.get(BONES[3].cleaned), 1, 'the bone used is cleaned first');
  assert.equal(BONES.filter(bone => p.items.get(bone.cleaned)).length, 1, 'one at a time');
  h.tick(4 * 7);
  for (const bone of BONES) {
    assert.equal(p.items.get(bone.vinegar) ?? 0, 0);
    assert.equal(p.items.get(bone.cleaned), 1, 'one use cleans every potted bone');
  }
  assert.equal(h.cleaning(), false);

  assert.equal(h.variant(p), 'finishing-up');
  h.line(p, "That's the last of them!");
  assert.equal(p.getAttribute('quest.rag_and_bone_man_i.handed'), ALL_BONES);
  for (const bone of BONES) assert.equal(p.items.get(bone.cleaned) ?? 0, 0);
  const action = h.action(p, COMPLETE_ACTION);
  assert.equal(action.handled, true);
  assert.equal(h.quest.isComplete(p), true);
  assert.equal(h.quest.getStage(p), 2);
  assert.equal(p.lastConfig(VARP), 4);
  assert.equal(p.xp.get(core.Skill.COOKING), 500);
  assert.equal(p.xp.get(core.Skill.PRAYER), 500);
  assert.equal(Number(p.getAttribute('quest.points')), 1);
  for (const bone of BONES) {
    assert.equal(h.questItem(p, bone.raw).allowed, false, 'a completed quest no longer drops its bones');
  }

  runtime.sendQuestVarps({ player: p });
  assert.equal(p.lastConfig(VARP), 4, 'login/replay resends the completed wire value');

  h.action(p, COMPLETE_ACTION);
  assert.equal(p.xp.get(core.Skill.COOKING), 500, 'completion cannot be rewarded twice');
  assert.equal(Number(p.getAttribute('quest.points')), 1);
  assert.equal(h.variant(p), 'after-rag-and-bone-man-i');
});

test('existing durable saves replay 0/1/4 on the shared varp', () => {
  const h = harness();
  const fresh = makePlayer();
  runtime.sendQuestVarps({ player: fresh });
  assert.equal(fresh.lastConfig(VARP), 0);

  const started = makePlayer();
  h.quest.setStage(started, 1);
  assert.equal(started.lastConfig(VARP), 1);
  runtime.sendQuestVarps({ player: started });
  assert.equal(started.lastConfig(VARP), 1);

  // A save made before the mapping fix stored durable stage 2. It must still load complete.
  const oldSave = makePlayer();
  oldSave.attrs.set('quest.rag_and_bone_man_i.stage', 2);
  runtime.sendQuestVarps({ player: oldSave });
  assert.equal(oldSave.lastConfig(VARP), 4);
  assert.equal(h.quest.isComplete(oldSave), true);
});

test('all handed-in bones but unfinished still offers finishing-up and completes', () => {
  const h = harness();
  const p = makePlayer();
  h.start(p);
  p.attrs.set('quest.rag_and_bone_man_i.handed', ALL_BONES);
  assert.equal(h.variant(p), 'finishing-up');
  h.action(p, COMPLETE_ACTION);
  assert.equal(h.quest.isComplete(p), true);
  assert.equal(p.lastConfig(VARP), 4);
});

test('hand-in consumes cleaned bones and partial runs stay in progress', () => {
  const h = harness();
  const p = makePlayer();
  h.start(p);
  p.items.set(core.ItemIdentifiers.GOBLIN_SKULL_2, 1);
  p.items.set(core.ItemIdentifiers.BEAR_RIBS_2, 1);
  assert.equal(h.variant(p), 'handing-in-some-bones');
  h.line(p, "Wonderful! I'll put this with the rest.");
  assert.equal(p.items.get(core.ItemIdentifiers.GOBLIN_SKULL_2) ?? 0, 0);
  assert.equal(p.items.get(core.ItemIdentifiers.BEAR_RIBS_2) ?? 0, 0);
  assert.equal(p.getAttribute('quest.rag_and_bone_man_i.handed'), 0b11);
  assert.equal(h.quest.getStage(p), 1);
  assert.equal(p.lastConfig(VARP), 1);
});

test('cleaning stops when the player clicks away or is no longer at the fire, and needs a cooker', () => {
  const h = harness();
  const p = makePlayer();
  h.start(p);
  for (const bone of BONES) p.items.set(bone.vinegar, 1);
  const cleaned = () => BONES.filter(bone => p.items.get(bone.cleaned)).length;
  h.itemOnObject[0](useOnFire(p, BONES[0].vinegar));
  h.tick(2);
  (h.custom['player:interaction-cleared'][0])({ player: p });
  h.tick(20);
  assert.equal(cleaned(), 1);

  h.itemOnObject[0](useOnFire(p, BONES[1].vinegar));
  h.tick(2);
  p.location = new core.Location(3370, 3505, 0);
  h.tick(20);
  assert.equal(cleaned(), 2);
  assert.equal(h.cleaning(), false);

  p.location = undefined;
  const wishList = { ...useOnFire(p, BONES[2].vinegar), definition: core.ObjectDefinition.forId(14010) };
  h.itemOnObject[0](wishList);
  assert.equal(wishList.handled, false);
  const range = { ...useOnFire(p, BONES[2].vinegar), definition: core.ObjectDefinition.forId(core.ObjectIdentifiers.COOKING_RANGE) };
  h.itemOnObject[0](range);
  assert.equal(range.handled, true, 'a range cleans them too');
});

test('a bone an older save left in the pot-boiler comes back at login', () => {
  const h = harness();
  const p = makePlayer();
  p.attrs.set('quest.rag_and_bone_man_i.boiler', core.ItemIdentifiers.GOBLIN_SKULL_IN_VINEGAR);
  h.logins[0]({ player: p });
  assert.equal(p.items.get(core.ItemIdentifiers.GOBLIN_SKULL_IN_VINEGAR), 1);
  assert.equal(p.getAttribute('quest.rag_and_bone_man_i.boiler'), 0);
});
