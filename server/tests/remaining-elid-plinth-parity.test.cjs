// From server/: node --test tests/remaining-elid-plinth-parity.test.cjs
// Cache-backed check that the Elidinis plinth is the real map multiloc 10389 at
// (3426,2930), transformed by stage varbit 1444 (55 -> 10438, 60 -> 10439).
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
const runtime = require('../plugins/quests/QuestRuntime');

runtime.startTranscript = () => true;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
});

function setup({ pvp = false } = {}) {
  const hooks = { itemOnObject: [], objects: [], login: [], custom: new Map() };
  const registrations = [];
  const core = {
    ...PluginManager.getCoreApi(),
    CombatSpecial: { updateBar() {} },
    WorldDefinition: { hasGlobalWorldTag: (tag) => pvp && tag === 'pvp' },
    ObjectManager: {
      register(object) { registrations.push({ id: object.getId?.() ?? object.id, x: object.getLocation?.().getX?.(), y: object.getLocation?.().getY?.() }); },
      deregister() {},
    },
  };
  const api = new Proxy({
    core,
    persistAttribute() {},
    getWorld: () => ({ getNpcs: () => [] }),
    getItemOnGroundManager: () => ({ getGroundItem: () => null, registerLocation() {} }),
    onItemOnObject(fn) { hooks.itemOnObject.push(fn); },
    onObjectInteraction(target, actions) {
      if (typeof target === 'function') hooks.objects.push(target);
      else hooks.objects.push(...Object.values(actions ?? {}));
    },
    onPlayerLogin(fn) { hooks.login.push(fn); },
    onCustomEvent(name, fn) { const list = hooks.custom.get(name) ?? []; list.push(fn); hooks.custom.set(name, list); },
    emitCustomEvent(name, event) { for (const fn of hooks.custom.get(name) ?? []) fn(event); },
  }, { get(target, key) { return target[key] ?? (() => {}); } });
  require('../plugins/quests/quests/SpiritsOfTheElid.Quest')(api);
  const quest = runtime.getRegisteredQuests().at(-1);

  const attrs = new Map(), inventory = new Map(), varbits = new Map(), xp = [], levels = new Map();
  const status = { special: 100, run: 100, poison: 0, venomed: false };
  const messages = [], animations = [];
  const sender = new Proxy({
    sendVarbit(id, value) { varbits.set(id, value); return sender; },
    sendConfig(id, value) { varbits.set(id, value); return sender; },
    getVarbit(id) { return varbits.get(id) ?? 0; },
    sendTypedMessage(type, text) { messages.push(text); return sender; },
  }, { get(target, key) { return target[key] ?? (() => sender); } });
  const player = {
    getUsername: () => 'elid-plinth-test',
    getAttribute: (key) => attrs.get(key),
    setAttribute: (key, value) => attrs.set(key, value),
    getPacketSender: () => sender,
    getInventory: () => ({
      getAmount: (id) => inventory.get(id) ?? 0,
      deleteNumber(id, count) { inventory.set(id, Math.max(0, (inventory.get(id) ?? 0) - count)); },
      adds(id, count) { inventory.set(id, (inventory.get(id) ?? 0) + count); },
      isFull: () => false,
      getFreeSlots: () => 28,
    }),
    getEquipment: () => ({ getItems: () => [], get: () => null }),
    getSkillManager: () => ({
      getCurrentLevel: (skill) => levels.get(skill) ?? 99, getMaxLevel: () => 99,
      setCurrentLevels(skill, level) { levels.set(skill, level); }, updateSkill() {},
      addExperiences(skill, amount) { xp.push({ skill, amount }); },
    }),
    getLocation: () => new core.Location(3426, 2930, 0),
    moveTo() {},
    getPrivateArea: () => null,
    getDialogueManager: () => ({ isActive: () => false, reset() {}, startDialogues() {} }),
    getMovementQueue: () => ({ reset() { return this; }, setBlockMovement() { return this; } }),
    performAnimation(animation) { animations.push(animation.getId?.() ?? animation.id); },
    getSpecialPercentage: () => status.special,
    getRunEnergy: () => status.run,
    setPrayerPointDrain() {},
    setSpecialPercentage(value) { status.special = value; },
    setRunEnergy(value) { status.run = value; },
    setPoisonDamage(value) { status.poison = value; },
    setVenomed(value) { status.venomed = value; },
    sendMessage(text) { messages.push(text); },
    isPlayer: () => true,
    isRegistered: () => true,
  };
  const login = () => { for (const fn of hooks.login) fn({ player }); };
  const itemOnObject = (itemId, objectId) => {
    const event = { player, itemId, objectId, handled: false };
    for (const fn of hooks.itemOnObject) fn(event);
    return event;
  };
  const pray = (objectId) => {
    const event = { player, objectId, clickType: 1, definition: { getActions: () => ['Pray-at'] }, handled: false };
    for (const fn of hooks.objects) fn(event);
    return event;
  };
  const complete = () => api.emitCustomEvent('npc-dialogue:action', { player, startedOn: player.getLocation().clone(), stepId: 'G39MGw', step: { id: 'G39MGw' }, playing: { page: 'Spirits of the Elid' } });
  return { hooks, core, quest, player, attrs, inventory, varbits, xp, levels, status, messages, animations, registrations, login, itemOnObject, pray, complete };
}

test('Elidinis plinth is the native 10389 map object and completion keeps the native transform', () => {
  const loc = CacheDefinitions.getObject(10389);
  assert.equal(loc?.transformVarbit, 1444, '10389 is the stage-driven native multiloc');
  assert.equal(loc?.transforms?.[55], 10438, 'stage 55 resolves to the plinth');
  assert.equal(loc?.transforms?.[60], 10439, 'stage 60 resolves to the placed statuette');
  assert.equal(CacheDefinitions.getObject(10439)?.actions?.filter(Boolean).includes('Pray-at'), true);

  const h = setup();
  const I = h.core.ItemIdentifiers;
  assert.equal(h.registrations.some((entry) => entry.id === 10438 || entry.id === 10439), false,
    'no displaced manual shrine object is placed at bootstrap');

  h.quest.setStage(h.player, 55);
  h.login();
  assert.equal(h.registrations.some((entry) => entry.id === 10438 || entry.id === 10439), false,
    'login does not place a manual shrine object');
  h.inventory.set(I.STATUETTE_2, 1);
  const use = h.itemOnObject(I.STATUETTE_2, 10389);
  assert.equal(use.handled, true);
  assert.equal(h.inventory.get(I.STATUETTE_2), 0, 'native map parent accepts the statuette');
  h.complete();
  assert.equal(h.quest.getStage(h.player), 60);
  assert.equal(h.quest.isComplete(h.player), true);
  assert.equal(h.xp.length, 3, 'rewards are granted once');
  assert.equal(h.registrations.some((entry) => entry.id === 10438 || entry.id === 10439), false,
    'completion relies on the native transform, not a manual object');

  // The league's "Pray at the Elidinis Statuette" hears this prayer (rsprox 1788 t5542), once a prayer.
  const prayed = [];
  h.hooks.custom.set('spirits-of-the-elid:statuette-prayed', [(event) => prayed.push(event.player)]);
  const prayers = h.pray(10389);
  assert.deepEqual(prayed, [h.player], 'one event for the prayer');
  assert.equal(prayers.handled, true, 'the native parent remains prayable after completion');
  assert.equal(h.quest.getStage(h.player), 60, 'prayer never advances or repeats the quest');

  const xpCount = h.xp.length;
  h.varbits.clear();
  h.login();
  assert.equal(h.quest.isComplete(h.player), true);
  assert.equal(h.xp.length, xpCount, 'relogin does not replay rewards');
  assert.equal(h.registrations.some((entry) => entry.id === 10438 || entry.id === 10439), false,
    'relogin does not restore the old manual placement');

  const child = setup();
  const childI = child.core.ItemIdentifiers;
  child.quest.setStage(child.player, 55);
  child.inventory.set(childI.STATUETTE_2, 1);
  assert.equal(child.itemOnObject(childI.STATUETTE_2, 10438).handled, true,
    'the real resolved child id remains usable');
  assert.equal(child.inventory.get(childI.STATUETTE_2), 0);
});

test('praying at the Elidinis Statuette restores and boosts Hitpoints by 7', () => {
  const h = setup();
  const { Skill } = h.core;
  h.quest.setStage(h.player, 60);
  h.levels.set(Skill.HITPOINTS, 40);
  h.levels.set(Skill.PRAYER, 10);
  Object.assign(h.status, { special: 25, run: 5, poison: 6, venomed: true });

  assert.equal(h.pray(10439).handled, true);
  assert.equal(h.levels.get(Skill.HITPOINTS), 106, 'Hitpoints restored with the +7 boost (Wiki)');
  assert.equal(h.levels.get(Skill.PRAYER), 99, 'Prayer restored');
  assert.deepEqual(h.status, { special: 100, run: 100, poison: 0, venomed: false },
    'special attack and run energy restored, poison and venom cured');
  // rsprox recordings 333, 1023 and 1788: these lines in this order, the animation only with a recharge.
  assert.deepEqual(h.messages, ['You recharge your prayer points.', 'You feel much healthier after praying in the shrine.',
    'You feel invigorated.']);
  assert.deepEqual(h.animations, [645]);

  h.messages.length = 0;
  h.animations.length = 0;
  h.levels.set(Skill.HITPOINTS, 115);
  h.pray(10439);
  assert.equal(h.levels.get(Skill.HITPOINTS), 115, 'a higher boost is never lowered');
  assert.deepEqual(h.messages, ['You already have full prayer points.', 'You feel much healthier after praying in the shrine.'],
    'nothing to recharge or invigorate');
  assert.deepEqual(h.animations, [], 'no animation without a recharge');
});

test('the Elidinis Statuette restores no Hitpoints on a PvP world', () => {
  const h = setup({ pvp: true });
  const { Skill } = h.core;
  h.quest.setStage(h.player, 60);
  h.levels.set(Skill.HITPOINTS, 40);
  h.pray(10439);
  assert.equal(h.levels.get(Skill.HITPOINTS), 40, 'Wiki changes, 15 May 2014');
  assert.equal(h.messages.includes('You feel much healthier after praying in the shrine.'), false);
});

test('the Elidinis Statuette cures bleed, with the diary and league lines straight after the Prayer line (rsprox 1788)', () => {
  const h = setup();
  const { Skill } = h.core;
  h.quest.setStage(h.player, 60);
  h.levels.set(Skill.PRAYER, 10);
  const cures = [];
  h.hooks.custom.set('combat:clear-bleed', [(event) => { cures.push(event.target); h.messages.push('[bleed cured]'); }]);
  h.hooks.custom.set('diary:task', [() => h.messages.push('[diary]')]);
  h.hooks.custom.set('spirits-of-the-elid:statuette-prayed', [() => h.messages.push('[league]')]);
  h.pray(10439);
  assert.deepEqual(cures, [h.player], 'Wiki (Elidinis Statuette): cures bleed');
  assert.deepEqual(h.messages.slice(0, 4), ['You recharge your prayer points.', '[diary]', '[league]',
    'You feel much healthier after praying in the shrine.']);
});
