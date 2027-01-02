// The Great Brain Robbery (q052) registered-dispatch contract.
// From server/: node --test tests/qh728-q052.test.cjs
//
// The registered handlers on their own, with the transcript's condition ids: what each answers
// at a supplied stage. The steps themselves, talk by talk on a real player, are
// tests/great-brain-robbery-capture.test.cjs.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

require('node:test').before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(
    require('node:path').resolve(__dirname, '..'));
});
const { PluginManager } = require('../dist/plugins/PluginManager');
const runtime = require('../plugins/quests/QuestRuntime');
const core = PluginManager.getCoreApi();

const transcripts = [];
runtime.startTranscript = (_api, _player, npcId, page, variant, select) => {
  transcripts.push({ npcId, page, variant, select });
  return true;
};

function setup({ mockRescueStatus = true, registerRecipeForDisaster = false } = {}) {
  transcripts.length = 0;
  const custom = new Map();
  let piratePeteRescueComplete = true;
  const npcHandlers = [];
  const npcDeathHandlers = [];
  const objectHandlers = [];
  const routeHandlers = [];
  const itemOnObjectHandlers = [];
  const itemOnItemHandlers = [];
  const itemActions = new Map();
  const groundHandlers = [];
  const conditionAnswerHandlers = [];
  const objects = [];
  const dropped = [];
  const spawned = [];
  const loginHandlers = [];
  const logoutHandlers = [];
  const completedQuests = new Set(['creature_of_fenkenstrain', 'cabin_fever']);
  const messages = [];
  let lastXpReward = null;
  const varbits = new Map();
  const configs = new Map();

  const questCore = {
    ...core,
    ObjectManager: {
      objectsAt: (tile) => objects.filter((o) => {
        const at = o.getLocation();
        return at.getX() === tile.getX() && at.getY() === tile.getY() && at.getZ() === tile.getZ();
      }),
      exists: (id, tile) => objects.some((o) => {
        const at = o.getLocation();
        return o.getId() === id && at.getX() === tile.getX() && at.getY() === tile.getY() && at.getZ() === tile.getZ();
      }),
      register: (object) => objects.push(object),
      deregister: (object) => {
        const index = objects.indexOf(object);
        if (index >= 0) objects.splice(index, 1);
      },
    },
    RegionManager: { blocked: () => false },
    // At once: the cast and its ticks are tests/brother-tranquility.test.cjs's.
    TeleportHandler: { teleport: (traveller, to) => traveller.moveTo(to) },
  };

  const api = new Proxy({
    core: questCore,
    persistAttribute() {},
    spawnNpc(definition) {
      const npc = { id: definition.id, definition, removed: false };
      spawned.push(npc);
      return npc;
    },
    removeNpc(npc) {
      npc.removed = true;
    },
    getItemOnGroundManager() {
      return { registerLocation: (player, item, location) => dropped.push({ player, item, location }) };
    },
    onNpcInteraction(handler) { npcHandlers.push(handler); },
    onNpcDeath(handler) { npcDeathHandlers.push(handler); },
    onObjectInteraction(handler) { objectHandlers.push(handler); },
    onObjectRoute(handler) { routeHandlers.push(handler); },
    onItemOnObject(handler) { itemOnObjectHandlers.push(handler); },
    onItemOnItem(handler) { itemOnItemHandlers.push(handler); },
    onItemAction(name, actions) { itemActions.set(name, actions); },
    onGroundItemPickup(handler) { groundHandlers.push(handler); },
    onNpcDialogueCondition(handler) { conditionAnswerHandlers.push(handler); },
    onCustomEvent(name, handler) {
      const handlers = custom.get(name) ?? [];
      handlers.push(handler);
      custom.set(name, handlers);
    },
    emitCustomEvent(name, payload) {
      if (name === 'xpreward:open') lastXpReward = payload;
      if (name === 'quest:is-complete' && completedQuests.has(payload.key)) payload.complete = true;
      if (mockRescueStatus && name === 'recipe-for-disaster:rescue-status'
        && payload.rescue === 'pirate-pete' && piratePeteRescueComplete) payload.complete = true;
      for (const handler of custom.get(name) ?? []) handler(payload);
    },
    onPlayerLogin(handler) { loginHandlers.push(handler); },
    onPlayerLogout(handler) { logoutHandlers.push(handler); },
  }, { get(target, key) { return key in target ? target[key] : () => {}; } });

  require('../plugins/quests/quests/GreatBrainRobbery.Quest')(api);
  if (registerRecipeForDisaster) require('../plugins/quests/quests/RecipeForDisaster.Quest')(api);
  const quest = runtime.getRegisteredQuests().findLast((entry) => entry.key === 'great_brain_robbery');

  const attributes = new Map();
  const skills = new Map();
  const xpGained = [];
  const slots = new Array(28).fill(null);
  let location = new core.Location(3681, 2963, 0);

  const inventory = {
    getAmount: (id) => slots.reduce((sum, slot) => sum + (slot?.id === id ? slot.amount : 0), 0),
    adds(id, amount = 1) {
      let slot = slots.find((entry) => entry?.id === id);
      if (!slot) {
        const free = slots.indexOf(null);
        if (free < 0) return false;
        slot = { id, amount: 0, getId() { return this.id; }, getAmount() { return this.amount; } };
        slots[free] = slot;
      }
      slot.amount += amount;
      return true;
    },
    deleteNumber(id, amount = 1) {
      let left = amount;
      for (let i = 0; i < slots.length && left > 0; i++) {
        const slot = slots[i];
        if (slot?.id !== id) continue;
        const take = Math.min(slot.amount, left);
        slot.amount -= take;
        left -= take;
        if (slot.amount === 0) slots[i] = null;
      }
      return left === 0;
    },
    getFreeSlots: () => slots.filter((slot) => slot === null).length,
    isFull: () => slots.every((slot) => slot !== null),
    forceAdd(_player, item) {
      if (this.isFull()) {
        dropped.push({ player, item, location });
      } else {
        this.adds(item.getId(), item.getAmount());
      }
      return true;
    },
    get(slot) {
      return slots[slot] ?? null;
    },
    getItems: () => slots,
    deleteAtSlot(slot, amount = 1) {
      const entry = slots[slot];
      if (!entry) return false;
      entry.amount -= amount;
      if (entry.amount <= 0) slots[slot] = null;
      return true;
    },
  };

  const equipment = new Map();
  attributes.set('recipe-for-disaster:rescues', 4);
  const skillManager = {
    getCurrentLevel: (skill) => skills.get(skill) ?? 99,
    getMaxLevel: (skill) => skills.get(skill) ?? 99,
    getExperience: (skill) => xpGained.filter((entry) => entry.skill === skill).reduce((sum, e) => sum + e.amount, 0),
    addExperience(skill, amount) { xpGained.push({ skill, amount }); },
    addExperiences(skill, amount) { xpGained.push({ skill, amount }); },
    setCurrentLevel(skill, value) { skills.set(skill, value); },
  };

  const sender = new Proxy({
    sendVarbit(id, value) { varbits.set(id, value); return sender; },
    sendConfig(id, value) { configs.set(id, value); return sender; },
  }, { get(target, key) { return key in target ? target[key] : () => sender; } });

  const player = {
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => inventory,
    getEquipment: () => ({ get: (slot) => equipment.get(slot) ?? null, set: () => {} }),
    getPacketSender: () => sender,
    getDialogueManager: () => ({ isActive: () => false, getCurrent: () => null }),
    getSkillManager: () => skillManager,
    getLocation: () => location,
    moveTo(next) { location = next; },
    getPrivateArea: () => null,
    getUsername: () => 'qh728-q052',
    sendMessage: (message) => messages.push(message),
    isRegistered: () => true,
    getHitpoints: () => 99,
    isDyingReturn: () => false,
    isTeleportingReturn: () => false,
    isPlayer: () => true,
    isPlayerBot: () => false,
  };
  require('./free-to-act.cjs')(player);

  const objectEvent = (objectId, action, at) => {
    const tile = at ?? location;
    const object = new core.GameObject(objectId, new core.Location(tile.getX(), tile.getY(), tile.getZ()), 10, 0, null);
    return {
      player,
      objectId,
      object,
      clickType: 1,
      location: object.getLocation(),
      definition: { getInteractions: () => [action] },
      handled: false,
    };
  };

  const dispatchObject = (objectId, action, at) => {
    const event = objectEvent(objectId, action, at);
    for (const handler of objectHandlers) handler(event);
    return event;
  };
  const npc = (npcId, action = 'Talk-to', at) => {
    const event = {
      player, npcId, clickType: 1, location: at ?? location,
      definition: { getActions: () => [action] }, handled: false,
    };
    for (const handler of npcHandlers) handler(event);
    return event;
  };
  const action = (stepId, npcId = core.NpcIdentifiers.BROTHER_TRANQUILITY) => {
    const event = { player, startedOn: location, npcId, stepId, handled: false };
    for (const handler of custom.get('npc-dialogue:action') ?? []) handler(event);
    return event;
  };
  const condition = (stepId) => {
    for (const handler of custom.get('npc-dialogue:condition') ?? []) handler({ player, npcId: core.NpcIdentifiers.BROTHER_TRANQUILITY, stepId });
  };
  const answer = (stepId) => {
    for (const handler of conditionAnswerHandlers) {
      const result = handler({ player, npcId: core.NpcIdentifiers.BROTHER_TRANQUILITY, stepId });
      if (result !== null && result !== undefined) return result;
    }
    return null;
  };
  const itemOnObject = (itemId, objectId, at) => {
    const tile = at ?? location;
    const event = {
      player, itemId, objectId, location: tile,
      object: new core.GameObject(objectId, new core.Location(tile.getX(), tile.getY(), tile.getZ()), 10, 0, null),
      handled: false,
    };
    for (const handler of itemOnObjectHandlers) handler(event);
    return event;
  };
  const itemOnItem = (usedItemId, usedWithItemId) => {
    const event = { player, usedItemId, usedWithItemId, handled: false };
    for (const handler of itemOnItemHandlers) handler(event);
    return event;
  };
  const itemAction = (name, itemId, option) => {
    const entry = itemActions.get(name);
    const handler = entry?.[option];
    if (!handler) return false;
    const slot = slots.findIndex((s) => s?.id === itemId);
    return handler({ player, itemId, option, item: inventory.get(slot), slot });
  };
  const ground = (itemId) => {
    const event = { player, groundItemId: itemId, location };
    for (const handler of groundHandlers) handler(event);
    return event;
  };
  const death = (npcId) => {
    for (const handler of npcDeathHandlers) handler({ player, npcId, killer: player, location });
  };
  const stage = (value) => quest.setStage(player, value);
  const put = (id, amount = 1) => inventory.adds(id, amount);
  const equip = (slot, id) => equipment.set(slot, { getId: () => id });
  const setLocation = (x, y, z = 0) => { location = new core.Location(x, y, z); };
  const doorToggle = (objectId, at = location) => {
    const event = { player, objectId, location: at, handled: false };
    for (const handler of custom.get('door:toggle') ?? []) handler(event);
    return event;
  };
  const ladder = (objectId, action, at) => {
    const event = objectEvent(objectId, action, at);
    for (const handler of custom.get('ladders:climb') ?? []) handler(event);
    return event;
  };

  return {
    quest, player, attributes, slots, dropped, spawned, objects, messages, varbits, configs, xpGained, transcripts,
    get lastXpReward() { return lastXpReward; },
    dispatchObject, doorToggle, ladder, npc, action, condition, answer, itemOnObject, itemOnItem, itemAction, ground, death,
    stage, put, equip, setLocation, inventory,
    loginAs: (target) => { for (const handler of loginHandlers) handler({ player: target }); },
    logoutAs: (target) => { for (const handler of logoutHandlers) handler({ player: target }); },
    playerLogin: () => {
      for (const handler of loginHandlers) handler({ player });
      runtime.sendQuestVarps({ player });
    },
    closeInterface: (interfaceId) => {
      for (const handler of custom.get('interface:closed') ?? []) handler({ player, interfaceId });
    },
    setLevel: (skill, level) => skills.set(skill, level),
    setQuestComplete: (key, complete) => complete ? completedQuests.add(key) : completedQuests.delete(key),
    setRescueComplete: (complete) => { piratePeteRescueComplete = complete; },
  };
}

test('start transcript gates on native skill and prerequisite requirements', () => {
  const h = setup();
  assert.equal(h.answer('zsGywr'), false);
  assert.equal(h.answer('jfYyLX'), true);
  h.setLevel(core.Skill.CRAFTING, 15);
  assert.equal(h.answer('zsGywr'), true);
  assert.equal(h.answer('jfYyLX'), false);
  h.setLevel(core.Skill.CRAFTING, 16);
  for (const [skill, level] of [[core.Skill.CONSTRUCTION, 29], [core.Skill.PRAYER, 49]]) {
    h.setLevel(skill, level);
    assert.equal(h.answer('zsGywr'), true, `${skill.getName()} ${level} is below its start requirement`);
    h.setLevel(skill, 99);
  }
  h.setQuestComplete('cabin_fever', false);
  assert.equal(h.answer('zsGywr'), true);
  h.setQuestComplete('cabin_fever', true);
  h.setQuestComplete('creature_of_fenkenstrain', false);
  assert.equal(h.answer('zsGywr'), true, 'Creature of Fenkenstrain is a required quest');
  h.setQuestComplete('creature_of_fenkenstrain', true);
  h.setRescueComplete(false);
  assert.equal(h.answer('zsGywr'), true, 'Pirate Pete is a required RFD subquest');
  h.setRescueComplete(true);
  assert.equal(h.answer('zsGywr'), false);
  assert.equal(h.answer('jfYyLX'), true);
});

test('RFD public rescue status satisfies the real Pirate Pete prerequisite query', () => {
  const h = setup({ mockRescueStatus: false, registerRecipeForDisaster: true });
  h.player.setAttribute('recipe-for-disaster:rescues', 0);
  assert.equal(h.answer('zsGywr'), true, 'RFD reports Pirate Pete incomplete');
  h.player.setAttribute('recipe-for-disaster:rescues', 4);
  assert.equal(h.answer('zsGywr'), false, 'RFD exposes the saved Pirate Pete completion flag');
});

test('a worn Medallion of the Deep replaces the fishbowl and diving apparatus', () => {
  const h = setup();
  h.put(core.ItemIdentifiers.FISHBOWL_HELMET, 1);
  h.put(core.ItemIdentifiers.DIVING_APPARATUS, 1);
  assert.equal(h.answer('STglHL'), false, 'without diving equipment the tunnel is unsafe');
  h.equip(core.Equipment.AMULET_SLOT, core.ItemIdentifiers.MEDALLION_OF_THE_DEEP);
  assert.equal(h.answer('STglHL'), true, 'the canonical necklace counts as both pieces of breathing equipment');
});

test('Sorebones repeats the first missing implement when a drop was not collected', () => {
  const h = setup();
  const I = core.ItemIdentifiers;
  h.stage(16);
  h.death(core.NpcIdentifiers.SOREBONES);
  assert.equal(h.dropped.at(-1).item.getId(), I.CRANIAL_CLAMP);
  h.death(core.NpcIdentifiers.SOREBONES_2);
  assert.equal(h.dropped.at(-1).item.getId(), I.CRANIAL_CLAMP,
    'an uncollected first drop is duplicated instead of advancing the lost-item sequence');
  h.put(I.CRANIAL_CLAMP, 1);
  h.death(core.NpcIdentifiers.SOREBONES);
  assert.equal(h.dropped.at(-1).item.getId(), I.BRAIN_TONGS,
    'after pickup, the next missing item becomes the next drop');
});

test('saved compact stages replay to the canonical varp 980 scale', () => {
  const h = setup();
  h.stage(19);
  h.configs.clear();
  h.playerLogin();
  assert.equal(h.configs.get(980), 120, 'boss-killed saves map below the 130 completion floor');
  h.stage(20);
  h.configs.clear();
  h.playerLogin();
  assert.equal(h.configs.get(980), 130, 'old stage-20 saves replay as native completion');
});

test('Rufus replaces a lost shipping order before the doctor is sent', () => {
  const h = setup();
  const I = core.ItemIdentifiers;
  h.stage(13);
  h.setLocation(3507, 3494, 0);
  h.npc(core.NpcIdentifiers.RUFUS_2, 'Talk-to');
  assert.equal(h.inventory.getAmount(I.SHIPPING_ORDER), 1);
  h.inventory.deleteNumber(I.SHIPPING_ORDER, 1);
  h.stage(13);
  h.npc(core.NpcIdentifiers.RUFUS_2, 'Talk-to');
  assert.equal(h.inventory.getAmount(I.SHIPPING_ORDER), 1, 'the order is reobtained from Rufus');
});

test('relog restores the crate transform the saved stage expects', () => {
  for (const [stage, expected] of [
    [10, 2],
    [11, 3],
    [12, 4],
    [13, 5],
    [14, 0],
  ]) {
    const h = setup();
    h.stage(stage);
    h.varbits.clear();
    h.playerLogin();
    assert.equal(h.varbits.get(3390), expected, `brain_crate at stage ${stage}`);
  }
});

test('quest map objects are isolated when players log in at different saved stages', () => {
  const h = setup();
  const O = core.ObjectIdentifiers;
  h.stage(14);
  h.attributes.set('quest.great_brain_robbery.stairs-fixed', true);
  h.playerLogin();

  const otherAttributes = new Map([['quest.great_brain_robbery.stage', 0]]);
  const otherSender = new Proxy({ sendVarbit() { return otherSender; } }, {
    get(target, key) { return key in target ? target[key] : () => otherSender; },
  });
  const otherPlayer = {
    getAttribute: (key) => otherAttributes.get(key),
    setAttribute: (key, value) => otherAttributes.set(key, value),
    getPacketSender: () => otherSender,
    getUsername: () => 'qh728-q052-other',
    getLocation: () => new core.Location(3681, 2963, 0),
  };
  h.loginAs(otherPlayer);

  const owned = (player, id) => h.objects.some((object) => object.getOwner() === player && object.getId() === id);
  assert.equal(owned(h.player, O.PEEPHOLE), true);
  assert.equal(owned(otherPlayer, O.PEEPHOLE), true);
  // The statue and the stairs are the map's own multilocs.
  for (const id of [O.STATUE_76, O.STATUE_77, O.STAIRS_101, O.STAIRS_102]) {
    assert.equal(h.objects.some((object) => object.getId() === id), false);
  }
  assert.equal(owned(h.player, O.CRATE_202), false, 'the shipped crate stays absent for the first player');
  // Issue 7020: no crate hotspot before Rufus hands over the crate parts (stage 9).
  assert.equal(owned(otherPlayer, O.CRATE_202), false, 'the fresh player has no crate on the tower yet');

  h.logoutAs(h.player);
  assert.equal(owned(h.player, O.PEEPHOLE), false, 'logout removes the first player’s owned scenery');
  assert.equal(owned(otherPlayer, O.PEEPHOLE), true, 'logout preserves the other player’s scenery');
  h.loginAs(h.player);
  assert.equal(owned(h.player, O.PEEPHOLE), true, 'relogin reconstructs the peephole');
  assert.equal(owned(h.player, O.CRATE_202), false, 'relogin leaves the completed shipment absent');
  assert.equal(owned(otherPlayer, O.PEEPHOLE), true, 'relogin leaves the other player unchanged');
});

test('early and shared-NPC interactions are not claimed by this quest', () => {
  const h = setup();
  const N = core.NpcIdentifiers;
  assert.equal(h.npc(N.RUFUS_2, 'Talk-to').handled, false);
  assert.equal(h.npc(N.DR_FENKENSTRAIN, 'Pickpocket').handled, false, 'Creature of Fenkenstrain keeps pickpocket');
  assert.equal(h.transcripts.length, 0);
  assert.equal(h.npc(N.BROTHER_TRANQUILITY, 'Talk-to').handled, true);
});

test('the blessed lamp Pray-over grants 5,000 XP once and consumes the lamp', () => {
  const h = setup();
  const I = core.ItemIdentifiers;
  h.quest.setStage(h.player, 20);
  h.put(I.BLESSED_LAMP, 1);
  const slot = h.slots.findIndex((entry) => entry?.id === I.BLESSED_LAMP);
  const before = h.xpGained.length;
  assert.equal(h.itemAction('Blessed lamp', I.BLESSED_LAMP, 'Pray-over'), true);
  const open = h.lastXpReward;
  assert.ok(open, 'the shared xpreward interface is opened');
  assert.equal(open.minLevel, 30);
  h.closeInterface(240);
  assert.equal(h.itemAction('Blessed lamp', I.BLESSED_LAMP, 'Pray-over'), true,
    'closing the XP choice releases the pending lamp so it can be opened again');
  const reopened = h.lastXpReward;
  assert.ok(reopened);
  const message = reopened.onConfirm(core.Skill.PRAYER, 'Prayer');
  assert.match(message, /5,000 experience in Prayer!$/);
  assert.equal(h.inventory.getAmount(I.BLESSED_LAMP), 0);
  assert.equal(h.slots[slot], null);
  assert.equal(h.xpGained.length, before + 1);
  assert.equal(h.xpGained.at(-1).amount, 5000);
  assert.equal(h.itemAction('Blessed lamp', I.BLESSED_LAMP, 'Pray-over'), false, 'no lamp left to use');
});
