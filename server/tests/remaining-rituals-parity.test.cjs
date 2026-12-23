const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const runtime = require('../plugins/quests/QuestRuntime');
const mining = require('../plugins/skills/Mining.plugin');
const { NpcDefinition } = require('../dist/game/definition/NpcDefinition');
const { ItemDefinition } = require('../dist/game/definition/ItemDefinition');
const { Inventory } = require('../dist/game/model/container/impl/Inventory');
const npcDialogues = require('../plugins/npcs/NpcDialogues.plugin');
npcDialogues.startDialogue = () => {};

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
});

const PICKAXE_ID = mining.PICKAXES_DESC[0].id;

function item(id, amount = 1) {
  return { id, amount, getId: () => id, getAmount: () => amount,
    getDefinition: () => ItemDefinition.forId(id) };
}

function setup(pluginPath) {
  const hooks = {
    custom: new Map(), variants: [], conditions: [], namedNpcs: [], npcs: [], objects: [],
    itemActions: [], namedItems: [], itemOnItem: [], itemOnNpc: [], itemOnObject: [], npcDeaths: [], npcHits: [], npcImmune: [], login: [], logout: [], npcRoutes: [],
  };
  const ground = new Map();
  const groundManager = {
    getGroundItem(username, id, tile) {
      return ground.get(`${username}:${id}:${tile.getX()}:${tile.getY()}`) ?? null;
    },
    registerLocation(player, groundItem, tile) {
      ground.set(`${player.getUsername()}:${groundItem.getId()}:${tile.getX()}:${tile.getY()}`, groundItem);
    },
  };
  const tasks = [];
  const cameras = [], songs = [], subInterfaces = [], spawned = [], interfaces = [], strings = new Map();
  const core = {
    ...PluginManager.getCoreApi(),
    CountdownTask: class { constructor(key, ticks, run) { Object.assign(this, { key, ticks, run }); } },
    TaskManager: { submit(task) { tasks.push(task); },
      cancelTasks(key) { for (let i = tasks.length - 1; i >= 0; i--) if (tasks[i].key === key) tasks.splice(i, 1); } },
    MapObjects: { get: () => null },
    ObjectManager: { register() {}, deregister() {} },
  };
  const originalRangedStart = core.RangedCombatMethod.prototype.start;
  core.RangedCombatMethod.prototype.start = function(player) { player.__rangedShots = (player.__rangedShots ?? 0) + 1; };
  const world = { getNpcs: () => [], getPlayers: () => [player] };
  const api = new Proxy({
    core,
    persistAttribute() {},
    registerArea() {},
    getItemOnGroundManager: () => groundManager,
    getWorld: () => world,
    spawnNpc(def) {
      const npc = { def, getId: () => def.id, getIndex: () => 9000 + spawned.length, getHitpoints: () => 10,
        getLocation: () => new core.Location(def.x, def.y, def.z), isRegistered: () => true,
        setPositionToFace(tile) { npc.facing = tile; }, setArea(area) { npc.area = area; },
        getArea: () => npc.area, performAnimation(animation) { npc.animation = animation?.id; } };
      spawned.push(npc);
      return npc;
    },
    onNpcDialogueVariant(fn) { hooks.variants.push(fn); },
    onNpcDialogueCondition(fn) { hooks.conditions.push(fn); },
    onNpcInteraction(target, actions) {
      if (typeof target === 'function') hooks.npcs.push(target);
      else hooks.namedNpcs.push({ name: target, actions });
    },
    onObjectInteraction(target, actions) {
      if (typeof target === 'function') hooks.objects.push(target);
      else hooks.namedNpcs.push({ name: target, actions });
    },
    onItemAction(target, actions) {
      if (typeof target === 'function') hooks.itemActions.push(target);
      else hooks.namedItems.push({ name: target, actions });
    },
    onItemOnItem(fn) { hooks.itemOnItem.push(fn); },
    onItemOnNpc(fn) { hooks.itemOnNpc.push(fn); },
    onItemOnObject(fn) { hooks.itemOnObject.push(fn); },
    onNpcDeath(fn) { hooks.npcDeaths.push(fn); },
    onNpcImmune(ids, fn) { hooks.npcImmune.push({ ids, fn }); },
    onNpcHitModify(fn) { hooks.npcHits.push(fn); },
    onNpcRoute(fn) { hooks.npcRoutes.push(fn); },
    onPlayerLogin(fn) { hooks.login.push(fn); },
    onPlayerLogout(fn) { hooks.logout.push(fn); },
    onCustomEvent(name, fn) {
      const list = hooks.custom.get(name) ?? [];
      list.push(fn);
      hooks.custom.set(name, list);
    },
    emitCustomEvent(name, event) {
      // Priest in Peril is a Shades of Mort'ton start requirement.
      if (name === 'quest:is-complete' && event.key === 'priest_in_peril') event.complete = true;
      for (const fn of hooks.custom.get(name) ?? []) fn(event);
    },
  }, { get(target, key) { return target[key] ?? (() => {}); } });

  require(pluginPath)(api);
  const quest = runtime.getRegisteredQuests().at(-1);
  const attrs = new Map();
  const inventory = new Map();
  const varbits = new Map();
  const configs = new Map();
  const messages = [];
  const xp = [];
  const equipment = { body: null, leg: null, weapon: null, hands: null, ammo: null };
  const levels = new Map(Object.values(core.Skill).map((skill) => [skill, 99]));
  let location = new core.Location(3432, 2929, 0);
  let forceMovement = null;
  let area = null;
  const movement = { reset() { return this; }, setBlockMovement(value) { this.blocked = value; return this; } };
  const combat = { rangedWeapon: null, ammunition: null,
    setRangedWeapon(value) { combat.rangedWeapon = value; },
    setAmmunition(value) { combat.ammunition = value; },
    getRangedWeapon: () => combat.rangedWeapon,
    getAmmunition: () => combat.ammunition,
    getCastSpell: () => null,
    getAutocastSpell: () => null,
    reset() {} };
  const sender = new Proxy({
    sendVarbit(id, value) { varbits.set(id, value); return sender; },
    sendConfig(id, value) { configs.set(id, value); return sender; },
    closeSubInterface() { return sender; },
    sendInterfaceRemoval() { return sender; },
    sendInterface() { return sender; },
    sendString() { return sender; },
    sendJingle() { return sender; },
    sendQuestList() { return sender; },
    sendInterfaceFlagsRange() { return sender; },
    sendSubInterface() { return sender; },
    sendInterfaceScript() { return sender; },
    sendCameraMoveTo(x, y, height, options) { cameras.push(['move', x, y, height, options]); return sender; },
    sendCameraLookAt(x, y, height, options) { cameras.push(['look', x, y, height, options]); return sender; },
    sendCameraReset() { cameras.push(['reset']); return sender; },
    sendSong(id) { songs.push(id); return sender; },
    sendJingle(id) { songs.push(id); return sender; },
    sendSubInterface(uid, id, type, options) { subInterfaces.push(['open', uid, id, options]); return sender; },
    mountSubInterface(uid, id, type, options) { subInterfaces.push(['open', uid, id, options]); return {}; },
    closeSubInterface(uid) { subInterfaces.push(['close', uid]); return sender; },
    sendInterface(id) { interfaces.push(id); return sender; },
    sendString(text, uid) { strings.set(uid, text); return sender; },
    sendInterfaceDisplayState() { return sender; },
  }, { get(target, key) { return target[key] ?? (() => sender); } });
  const player = {
    getUsername: () => 'rituals-test',
    getIndex: () => 266,
    getAttribute: (key) => attrs.get(key),
    setAttribute(key, value) { attrs.set(key, value); },
    getPacketSender: () => sender,
    getFrameUpdater: () => null,
    sendMessage(message) { messages.push(message); },
    getInventory: () => ({
      getAmount: (id) => inventory.get(id) ?? 0,
      contains: (id) => (inventory.get(id) ?? 0) > 0,
      deleteNumber(id, count) { inventory.set(id, Math.max(0, (inventory.get(id) ?? 0) - count)); },
      adds(id, count) { inventory.set(id, (inventory.get(id) ?? 0) + count); },
      addItem(entry) { inventory.set(entry.getId(), (inventory.get(entry.getId()) ?? 0) + entry.getAmount()); },
      forceAdd(_player, entry) { inventory.set(entry.getId(), (inventory.get(entry.getId()) ?? 0) + entry.getAmount()); },
      getFreeSlots: () => 28,
      isFull: () => false,
    }),
    getEquipment: () => ({
      get: (slot) => {
        const id = slot === core.Equipment.BODY_SLOT ? equipment.body
          : slot === core.Equipment.LEG_SLOT ? equipment.leg
            : slot === core.Equipment.HANDS_SLOT ? equipment.hands : equipment.weapon;
        return id === null ? null : { getId: () => id };
      },
      getItems: () => ({
        [core.Equipment.WEAPON_SLOT]: item(equipment.weapon ?? -1),
        [core.Equipment.AMMUNITION_SLOT]: item(equipment.ammo ?? -1),
      }),
    }),
    getSkillManager: () => ({
      getCurrentLevel: (skill) => levels.get(skill) ?? 99,
      getMaxLevel: (skill) => levels.get(skill) ?? 99,
      addExperiences(skill, amount) { xp.push({ skill, amount }); },
      setCurrentLevel() {}, setCurrentLevels() {}, updateSkill() {},
    }),
    getLocation: () => location,
    moveTo(value) { location = new core.Location(value.getX(), value.getY(), value.getZ()); },
    setLocation(value) { this.moveTo(value); },
    getForceMovement: () => forceMovement,
    setForceMovement(value) { forceMovement = value; return player; },
    getPrivateArea: () => area,
    setArea(value) { area = value; },
    getArea: () => area,
    getMovementQueue: () => movement,
    setUntargetable() {},
    getDialogueManager: () => ({ startDialogues() {}, reset() {}, isActive: () => false }),
    getFightType: () => ({ getBonusType: () => 0 }),
    getWeapon: () => null,
    getCombat: () => combat,
    getSize: () => 1,
    getAttackAnim: () => 426,
    isPlayer: () => true,
    getAsPlayer() { return player; },
    isNpc: () => false,
    isRegistered: () => true,
    performAnimation() {},
  };
  require('./side-tabs-stand-in.cjs')(player);
  const emit = (name, event = {}) => {
    const payload = { player, pages: quest.key === "tai_bwo_wannai_trio" ? [{ page: quest.name }] : [], ...event };
    api.emitCustomEvent(name, payload);
    return payload;
  };
  const action = (npcId, stepId) => emit('npc-dialogue:action', { npcId, stepId });
  const line = (npcId, text) => emit('npc-dialogue:line', { npcId, text });
  const object = (objectId, clickType = 1) => {
    const event = { player, objectId, clickType, location, definition: { getActions: () => ['Clear'] } };
    for (const fn of hooks.objects) fn(event);
    return event;
  };
  const npcInteraction = (npcId, extra = {}) => {
    const event = { player, npcId, handled: false, ...extra };
    for (const fn of hooks.npcs) fn(event);
    return event;
  };
  const itemOnObject = (itemId, objectId, extra = {}) => {
    const event = { player, itemId, objectId, ...extra };
    for (const fn of hooks.itemOnObject) fn(event);
    return event;
  };
  const itemOnNpc = (itemId, npcId) => {
    const event = { player, itemId, npcId, handled: false };
    for (const fn of hooks.itemOnNpc) fn(event);
    return event;
  };
  const makeTarget = () => {
    const def = NpcDefinition.forId(4763);
    return { getId: () => 4763, getCurrentDefinition: () => def,
      getLocation: () => new core.Location(3379, 9556, 0), getSize: () => 1,
      isNpc: () => true, isPlayer: () => false, getPrivateArea: () => null, getOwner: () => null };
  };
  const login = () => {
    for (const fn of hooks.login) fn({ player });
  };
  // As Player.onLogout does: the player leaves their area, then the logout hooks run.
  const logout = () => {
    player.getArea()?.leave(player, true);
    for (const fn of hooks.logout) fn({ player });
  };
  return {
    core, api, hooks, quest, attrs, inventory, varbits, configs, messages, xp, equipment, player,
    emit, action, line, object, npcInteraction, itemOnObject, itemOnNpc, login, logout, tasks, makeTarget, originalRangedStart, cameras, songs, subInterfaces, spawned, movement, interfaces, strings,
    runTasks(maxTicks = Infinity) {
      for (;;) {
        let index = -1, best = Infinity;
        for (let i = 0; i < tasks.length; i++) {
          if (tasks[i].ticks <= maxTicks && tasks[i].ticks < best) {
            best = tasks[i].ticks;
            index = i;
          }
        }
        if (index < 0) return;
        const [task] = tasks.splice(index, 1);
        task.run();
      }
    },
    give(id, amount = 1) { inventory.set(id, (inventory.get(id) ?? 0) + amount); },
    ground,
    setLocation(x, y, z = 0) { location = new core.Location(x, y, z); },
  };
}

test('Spirits of the Elid follows native varbit stages, spawns/telegrabs its key and clears real channels', () => {
  const h = setup('../plugins/quests/quests/SpiritsOfTheElid.Quest');
  const N = h.core.NpcIdentifiers, O = h.core.ObjectIdentifiers, I = h.core.ItemIdentifiers;
  h.emit('npc-dialogue:hook', { npcId: N.AWUSAH_THE_MAYOR, hook: 'quest:spirits-of-the-elid:start' });
  assert.equal(h.quest.getStage(h.player), 10);
  assert.equal(h.varbits.get(1444), 10);

  h.action(N.GHASLOR_THE_ELDER, '4JXIDh');
  assert.equal(h.quest.getStage(h.player), 20);
  assert.equal(h.inventory.get(I.BALLAD), 1);
  assert.ok(h.ground.has('rituals-test:6792:3432:2928'), 'ancestral key must be on the shrine table');
  const cupboard = h.hooks.namedNpcs.find((entry) => entry.name === 'Cupboard').actions;
  const cupboardObject = {
    getLocation: () => new h.core.Location(3420, 2930, 0), getType: () => 10, getFace: () => 0,
    getPrivateArea: () => null,
  };
  cupboard.Open({ player: h.player, objectId: 10384, object: cupboardObject, handled: false });
  cupboard.Search({ player: h.player, objectId: 10385, object: cupboardObject, location: new h.core.Location(3420, 2930, 0), handled: false });
  assert.equal(h.inventory.get(I.TORN_ROBE), 1);
  assert.equal(h.inventory.get(I.TORN_ROBE_2), 1);
  for (const fn of h.hooks.custom.get('magic:telekinetic-grab') ?? []) fn({ player: h.player, itemId: 6792 });
  // The grab leaves 20; live advances to 25 at the rope descent's fade (227/01788 tick 5036), as the lasso-step test checks.
  assert.equal(h.quest.getStage(h.player), 20);
  h.quest.setStage(h.player, 25);

  h.equipment.body = I.ROBE_OF_ELIDINIS;
  h.equipment.leg = I.ROBE_OF_ELIDINIS_2;
  h.give(I.ANCESTRAL_KEY, 1);
  h.give(I.BALLAD, 1);
  h.setLocation(3353, 9543); // the room before the doors: from anywhere else they lead back to the entrance
  h.emit('door:toggle', { objectId: O.DOOR_250 });
  assert.equal(h.quest.getStage(h.player), 27);
  assert.equal(h.player.getLocation().getX(), 3365, 'through to the golem corridor');

  for (const golem of [N.WHITE_GOLEM, N.GREY_GOLEM, N.BLACK_GOLEM]) {
    for (const fn of h.hooks.npcDeaths) fn({ killer: h.player, npcId: golem });
  }
  h.give(PICKAXE_ID, 1);
  h.setLocation(3365, 9538);
  h.object(10399);
  h.setLocation(3378, 9547);
  h.object(10396);
  h.equipment.weapon = I.MAGIC_SHORTBOW;
  h.equipment.ammo = I.RUNE_ARROW;
  h.setLocation(3375, 9556);
  h.npcInteraction(4763, { npc: h.makeTarget(), clickType: 2 });
  assert.equal(h.varbits.get(1450), 1);
  assert.equal(h.varbits.get(1449), 1);
  assert.equal(h.varbits.get(1451), 1);
  assert.equal(h.quest.getStage(h.player), 27, 'stage 30 is the lake door, not the channel');

  h.emit('door:toggle', { objectId: O.DOOR_248 });
  assert.equal(h.quest.getStage(h.player), 30);
  h.line(N.NIRRIE, 'throw away a statuette of Elidinis');
  assert.equal(h.quest.getStage(h.player), 35);
  h.line(N.AWUSAH_THE_MAYOR, 'deep crevice in the desert to the west');
  assert.equal(h.quest.getStage(h.player), 40);
  assert.ok(h.ground.has('rituals-test:6790:3442:2917'), 'Awusah places his shoes');

  h.emit('npc-dialogue:choice', { npcId: N.GENIE_3, option: 'Ok I agree to the deal.' });
  assert.equal(h.quest.getStage(h.player), 50);
  h.give(I.SOLE, 1);
  h.action(N.GENIE_3, 'CqbO1I');
  assert.equal(h.quest.getStage(h.player), 55);
  assert.equal(h.inventory.get(I.STATUETTE_2), 1);
  h.action(N.AWUSAH_THE_MAYOR, 'G39MGw');
  assert.equal(h.quest.getStage(h.player), 60);
  assert.equal(h.quest.isComplete(h.player), true);
});

test('Spirits of the Elid rejects wrong attack styles and premature statuette use', () => {
  const h = setup('../plugins/quests/quests/SpiritsOfTheElid.Quest');
  const N = h.core.NpcIdentifiers, I = h.core.ItemIdentifiers;
  const hitFor = (style) => {
    h.player.getFightType = () => ({ getBonusType: () => style });
    const damages = [{ damage: 12, setDamage(value) { this.damage = value; } }];
    const total = () => damages.reduce((sum, damage) => sum + damage.damage, 0);
    return { damages, hit: { getCombatType: () => h.core.CombatType.MELEE, getAttacker: () => h.player,
      getHits: () => damages, getTotalDamage: total } };
  };
  // Rolled and landed as the engine does it.
  const strike = (id, { damages, hit }) => {
    const npc = { getId: () => id };
    const event = { npc, hit, combatType: hit.getCombatType(), attacker: h.player, immune: false };
    for (const { ids, fn } of h.hooks.npcImmune) if (ids.includes(id)) fn(event);
    const rolled = hit.getTotalDamage();
    hit.getBlockedDamage = () => (event.immune ? rolled : undefined);
    if (event.immune) damages.forEach((damage) => damage.setDamage(0));
    for (const fn of h.hooks.npcHits) fn({ npc, hit });
  };
  for (const [npc, wrong, right] of [
    [N.WHITE_GOLEM, 1, 0],
    [N.GREY_GOLEM, 2, 1],
    [N.BLACK_GOLEM, 0, 2],
  ]) {
    let probe = hitFor(wrong);
    strike(npc, probe);
    assert.equal(probe.damages[0].damage, 0, `${npc} rejects the wrong style`);
    assert.ok(h.messages.some((message) => message.includes('only damage this golem with the')), `${npc} explains the required style`);
    probe = hitFor(right);
    strike(npc, probe);
    assert.equal(probe.damages[0].damage, 12, `${npc} accepts its required style`);
  }

  const before = h.quest.getStage(h.player);
  h.give(I.STATUETTE_2, 1);
  h.itemOnObject(I.STATUETTE_2, 10438);
  assert.equal(h.quest.getStage(h.player), before);
  assert.equal(h.quest.isComplete(h.player), false);
});

test('Spirits of the Elid migrates old stages and recovers lost key, robes and shoes', () => {
  const legacy = setup('../plugins/quests/quests/SpiritsOfTheElid.Quest');
  legacy.attrs.set('quest.spirits_of_the_elid.stage', 8);
  legacy.login();
  assert.equal(legacy.quest.getStage(legacy.player), 60);
  assert.equal(legacy.quest.isComplete(legacy.player), true);
  assert.equal(legacy.xp.length, 0, 'migration must not replay rewards');

  const h = setup('../plugins/quests/quests/SpiritsOfTheElid.Quest');
  const I = h.core.ItemIdentifiers;
  h.login();
  assert.equal(h.ground.size, 0, 'nothing quest-specific is placed before the quest');
  h.quest.setStage(h.player, 25);
  h.login();
  assert.ok(h.ground.has('rituals-test:6792:3432:2928'), 'lost key is restored on relog');
  h.quest.setStage(h.player, 40);
  h.login();
  assert.ok(h.ground.has('rituals-test:6790:3442:2917'), 'lost shoes are restored on relog');
  h.give(I.TORN_ROBE, 1);
  h.inventory.delete(I.TORN_ROBE);
  const cupboard = h.hooks.namedNpcs.find((entry) => entry.name === 'Cupboard').actions;
  cupboard.Search({ player: h.player, objectId: 10385,
    object: { getLocation: () => new h.core.Location(3420, 2930, 0), getType: () => 10, getFace: () => 0, getPrivateArea: () => null },
    location: new h.core.Location(3420, 2930, 0), handled: false });
  assert.equal(h.inventory.get(I.TORN_ROBE), 1, 'lost torn robes can be recovered');
});

/** The Flamtaer status is sent its numbers every 4 ticks (rsprox ea271680 t21-t125): the player stands in the temple and those ticks pass. */
function openFlamtaer(h) {
  h.setLocation(3505, 3315);
  h.login();
}
function refreshFlamtaer(h) {
  const temple = h.tasks.find((task) => typeof task.execute === 'function');
  assert.ok(temple, 'the temple is ticking');
  for (let i = 0; i < 5; i++) temple.execute();
}

/** Runs the building until its first build: the first attempt comes 3 ticks after the click. */
function firstBuild(h) {
  for (let i = 0; i < 10 && !h.xp.length; i++) h.tasks.splice(h.tasks.findIndex((task) => task.run), 1)[0].run();
}

test("Shades of Mort'ton repairs to native 100/20, sanctifies serum and completes once at 85", () => {
  const h = setup('../plugins/quests/quests/ShadesOfMortton.Quest');
  const I = h.core.ItemIdentifiers, O = h.core.ObjectIdentifiers, N = h.core.NpcIdentifiers;
  openFlamtaer(h);
  h.quest.setStage(h.player, 50);
  h.give(I.HAMMER, 1);
  h.object(O.BROKEN_WALL);
  assert.match(h.messages.at(-1), /material resource pool/);

  // One click is 25 attempts (rsprox.com 5da7a0577277491b8173df00b3aa4767 t26-t127); each build takes a set.
  h.give(I.LIMESTONE_BRICK, 20);
  h.give(I.PLANK, 20);
  h.give(I.SWAMP_PASTE, 100);
  h.equipment.hands = I.FLAMTAER_BRACELET;
  const random = Math.random;
  Math.random = () => 0; // every build roll succeeds
  const builds = () => h.xp.filter((entry) => entry.skill === h.core.Skill.CRAFTING && entry.amount === 76).length;
  try {
    h.object(O.BROKEN_WALL);
    h.object(O.BROKEN_WALL);
    h.object(O.BROKEN_WALL);
    assert.equal(builds(), 0, 'clicks do not build by themselves');
    h.runTasks();
    assert.equal(builds(), 25, 'one build attempt per interval, not one per click');
    assert.equal(h.quest.getStage(h.player), 55);
    for (let i = 0; i < 3; i++) {
      h.object(O.BROKEN_WALL);
      h.runTasks();
    }
  } finally {
    Math.random = random;
  }
  refreshFlamtaer(h);
  assert.equal(builds(), 100);
  assert.equal(h.configs.get(343), 100);
  assert.equal(h.configs.get(344), 6, '20 sets of 800 units less 100 builds of 150');
  assert.equal(h.inventory.get(I.LIMESTONE_BRICK), 0);
  assert.ok(h.configs.get(345) >= 20);
  assert.equal(h.quest.getStage(h.player), 60);

  h.give(I.TINDERBOX, 1);
  h.itemOnObject(I.TINDERBOX, O.FIRE_ALTAR);
  h.runTasks(3); // the flame takes 3 ticks after the click
  h.give(I.OLIVE_OIL_4_, 1);
  h.itemOnObject(I.OLIVE_OIL_4_, O.FLAMING_FIRE_ALTAR);
  assert.equal(h.quest.getStage(h.player), 65);
  assert.equal(h.inventory.get(I.SACRED_OIL_4_), 1);

  h.give(I.SERUM_207_4_, 1);
  h.itemOnObject(I.SERUM_207_4_, O.FLAMING_FIRE_ALTAR);
  assert.equal(h.inventory.get(I.SERUM_208_4_), 1);
  assert.ok((h.configs.get(340) & 128) !== 0, 'sanctifying 207 sets made_perm_serum bit 7');

  const inventory = new Inventory(h.player);
  h.player.getInventory = () => inventory;
  const oilSlot = 8, logSlot = 22;
  function preparePyreLogs(logId, oilFirst) {
    const oil = new h.core.Item(I.SACRED_OIL_4_, 1);
    const log = new h.core.Item(logId, 1);
    inventory.setItem(oilSlot, oil);
    inventory.setItem(logSlot, log);
    const [usedItem, usedWithItem, usedItemSlot, usedWithItemSlot] =
      oilFirst ? [oil, log, oilSlot, logSlot] : [log, oil, logSlot, oilSlot];
    h.hooks.itemOnItem[0]({
      player: h.player, usedItem, usedWithItem, usedItemSlot, usedWithItemSlot,
      usedItemId: usedItem.getId(), usedWithItemId: usedWithItem.getId(),
    });
  }
  const xpBefore = h.xp.length;
  preparePyreLogs(I.MAGIC_LOGS, true);
  assert.equal(h.quest.getStage(h.player), 70);
  assert.equal(inventory.forSlot(0).getId(), I.MAGIC_PYRE_LOGS, 'output occupies the first free slot');
  assert.equal(inventory.forSlot(oilSlot).getId(), I.VIAL);
  assert.equal(inventory.forSlot(logSlot).getId(), -1, 'the selected log slot is cleared');
  // Wiki (Pyre logs): magic pyre logs take 4 doses, at 5 Firemaking XP a dose.
  assert.deepEqual(h.xp.slice(xpBefore).map(({ skill, amount }) => [skill.getName?.() ?? String(skill), amount]), [["Firemaking", 20]]);
  // Wiki (Pyre logs): the other woods the funeral pyres burn, each made into its own pyre logs.
  for (const [logs, product, doses] of [
    [I.ARCTIC_PINE_LOGS, I.ARCTIC_PYRE_LOGS, 2], [I.TEAK_LOGS, I.TEAK_PYRE_LOGS, 3], [I.MAHOGANY_LOGS, I.MAHOGANY_PYRE_LOGS, 3],
    [I.CAMPHOR_LOGS, I.CAMPHOR_PYRE_LOGS, 4], [I.IRONWOOD_LOGS, I.IRONWOOD_PYRE_LOGS, 4],
    [I.REDWOOD_LOGS, I.REDWOOD_PYRE_LOGS, 4], [I.ROSEWOOD_LOGS, I.ROSEWOOD_PYRE_LOGS, 4],
  ]) {
    const xpAt = h.xp.length;
    preparePyreLogs(logs, false);
    assert.equal(inventory.getAmount(logs), 0, `log ${logs} is used`);
    assert.equal(inventory.getAmount(product), 1, `pyre logs ${product} are made`);
    assert.deepEqual(h.xp.slice(xpAt).map(({ amount }) => amount), [doses * 5]);
  }
  // The funeral pyres are the minigame's (ShadesOfMortton.plugin.js): it tells the quest.
  h.emit('shades-of-mortton:pyre-logs');
  assert.equal(h.quest.getStage(h.player), 75);
  h.emit('shades-of-mortton:burning');
  assert.equal(h.quest.getStage(h.player), 80);

  h.action(N.ULSQUIRE_SHAUNCY, 'LyXCwi');
  assert.equal(h.quest.getStage(h.player), 85);
  assert.equal(h.quest.isComplete(h.player), true);
  const xpCount = h.xp.length;
  h.action(N.ULSQUIRE_SHAUNCY, 'LyXCwi');
  assert.equal(h.xp.length, xpCount, 'completion rewards are granted once');
  assert.equal(h.configs.get(339), 85);
});

test('Tai Bwo Wannai Trio starts at the captured continue/menu boundaries, loads vessels and completes after the coin box', () => {
  const h = setup('../plugins/quests/quests/TaiBwoWannaiTrio.Quest');
  const I=h.core.ItemIdentifiers, N=h.core.NpcIdentifiers;
  h.emit('npc-dialogue:hook', {npcId:N.TIMFRAKU,hook:'quest:tai-bwo-wannai-trio:start'});
  assert.equal(h.quest.getStage(h.player),0,'Jungle Potion still gates the actual start');
  const sentAway=h.line(N.TIMFRAKU,'Well then adventurer, you would do better to rove elsewhere.');
  assert.equal(h.quest.getStage(h.player),0,'showing the line has not continued it');
  assert.equal(typeof sentAway.after,'function');sentAway.after();
  assert.equal(h.quest.getStage(h.player),1,'being sent away is the captured pre-quest stage');
  h.emit('npc-dialogue:hook',{npcId:N.TIMFRAKU,hook:'quest:tai-bwo-wannai-trio:start'});
  assert.equal(h.quest.getStage(h.player),1,'meeting Timfraku does not bypass Jungle Potion');
  h.attrs.set('quest.jungle_potion.stage',12);
  h.emit('npc-dialogue:menu',{npcId:N.TIMFRAKU,prompt:'Start the Tai Bwo Wannai Trio quest?'});
  assert.equal(h.quest.getStage(h.player),2);
  h.emit('npc-dialogue:hook',{npcId:N.TIMFRAKU,hook:'quest:tai-bwo-wannai-trio:start'});
  assert.equal(h.quest.getStage(h.player),3);

  h.give(I.KARAMBWAN_VESSEL,1);h.give(I.RAW_KARAMBWANJI,1);
  const use={player:h.player,usedItemId:I.RAW_KARAMBWANJI,usedWithItemId:I.KARAMBWAN_VESSEL};
  for(const fn of h.hooks.itemOnItem)fn(use);
  assert.equal(h.inventory.get(I.KARAMBWAN_VESSEL_3)??0,0,'loading is not instantaneous');
  h.runTasks(1);
  assert.equal(h.inventory.get(I.KARAMBWAN_VESSEL_3),1);
  assert.equal(h.inventory.get(I.KARAMBWAN_VESSEL),0);

  // The full brothers' captured progression is exercised by tai-bwo-wannai-trio-capture.
  h.quest.setStage(h.player,4);
  const box=h.action(N.TIMFRAKU,'kQApU7');
  assert.equal(h.quest.getStage(h.player),5,'coins arrive with their item box');
  assert.equal(h.inventory.get(I.COINS),2000);
  assert.equal(typeof box.after,'function');box.after();
  assert.equal(h.quest.getStage(h.player),6,'continuing the coin box completes');
  assert.equal(h.configs.get(320),6);
  h.action(N.TIMFRAKU,'kQApU7');h.action(N.TIMFRAKU,'SUa3hN');
  assert.equal(h.inventory.get(I.COINS),2000,'repeated actions never repay the reward');
});

test('Tai Bwo Wannai Trio refuses completion before all three sons return', () => {
  const h = setup('../plugins/quests/quests/TaiBwoWannaiTrio.Quest');
  const N = h.core.NpcIdentifiers;
  h.quest.setStage(h.player, 3);
  h.action(N.TIMFRAKU, 'SUa3hN');
  assert.equal(h.quest.getStage(h.player), 3);
  assert.equal(h.quest.isComplete(h.player), false);
});

test('Tai Bwo Wannai Trio migrates old completion without replaying the reward', () => {
  const h = setup('../plugins/quests/quests/TaiBwoWannaiTrio.Quest');
  h.attrs.set('quest.tai_bwo_wannai_trio.stage', 5);
  h.login();
  assert.equal(h.quest.getStage(h.player), 6);
  assert.equal(h.quest.isComplete(h.player), true);
  { const box=h.action(h.core.NpcIdentifiers.TIMFRAKU,'kQApU7');box.after?.(); }
  assert.equal(h.inventory.get(h.core.ItemIdentifiers.COINS) ?? 0, 0);
});

test('Tai Bwo Wannai Trio journal reflects captured native progress without advancing it', () => {
  const h=setup('../plugins/quests/quests/TaiBwoWannaiTrio.Quest'), A=h.attrs;
  h.quest.setStage(h.player,3);
  const journal=()=>h.quest.buildJournal(h.player,h.quest).join('\n').replace(/<col=\w+>/g,'');
  assert.match(journal(),/I need to find the three sons/);
  assert.doesNotMatch(journal(),/I must take a/);
  A.set('quest.tai_bwo_wannai_trio.tiadeche',2);
  assert.match(journal(),/^He will only return to the village once he has caught a\nKarambwan\./m);
  A.set('quest.tai_bwo_wannai_trio.tiadeche',3);
  assert.doesNotMatch(journal(),/He will only return/);
  assert.match(journal(),/<str>He has successfully caught a Karambwan\./);
  A.set('quest.tai_bwo_wannai_trio.tiadeche',4);
  assert.match(journal(),/^I must take a Karambwan vessel to Tinsay and retrieve\ncrafting instructions for Tiadeche\./m);
  A.set('quest.tai_bwo_wannai_trio.tiadeche',5);
  assert.match(journal(),/^I must take the crafting instructions to Tiadeche\./m);
  A.set('quest.tai_bwo_wannai_trio.tiadeche',6);
  assert.match(journal(),/<str>Tiadeche:/);
  for(const [value,text] of [[2,'He requires banana in Karamja rum'],[4,'He requires a seaweed in monkey skin sandwich'],[6,'He requires burnt Jogre bones marinated in Karambwanji']]){
    A.set('quest.tai_bwo_wannai_trio.tinsay',value);assert.ok(journal().includes(text));
  }
  A.set('quest.tai_bwo_wannai_trio.tamayu',3);
  assert.match(journal(),/^He appears to be having difficulty in the hunt\./m);
  A.set('quest.tai_bwo_wannai_trio.tamayu',4);
  assert.doesNotMatch(journal(),/^He appears to be having difficulty in the hunt\./m);
  assert.match(journal(),/<str>Tamayu has slain the Shaikahan!/);
  A.set('quest.tai_bwo_wannai_trio.lubufu',5);
  assert.match(journal(),/^I must give Lubufu 20 raw Karambwanji\./m);
  A.set('quest.tai_bwo_wannai_trio.lubufu',25);
  assert.doesNotMatch(journal(),/I must give Lubufu/);
  assert.match(journal(),/<str>I have given Lubufu 20 Karambwanji\./);
  assert.equal(h.quest.getStage(h.player),3,'reading never advances the quest');
  runtime.openJournal(h.player,h.quest);
  assert.match(h.strings.get((119<<16)|5),/Tai Bwo Wannai Trio/);
  assert.equal(h.quest.isComplete(h.player),false);
});

test("Shades of Mort'ton migrates old saves and publishes the native 207/208 cure bits", () => {
  const legacy = setup('../plugins/quests/quests/ShadesOfMortton.Quest');
  legacy.attrs.set('quest.shades_of_mortton.stage', 100);
  legacy.login();
  assert.equal(legacy.quest.getStage(legacy.player), 85);
  assert.equal(legacy.quest.isComplete(legacy.player), true);
  legacy.action(legacy.core.NpcIdentifiers.ULSQUIRE_SHAUNCY, 'LyXCwi');
  assert.equal(legacy.xp.length, 0, 'already-complete saves are not rewarded again');

  const temple = setup('../plugins/quests/quests/ShadesOfMortton.Quest');
  temple.quest.setStage(temple.player, 60);
  temple.attrs.set('quest.shades_of_mortton.met_razmire', 'cured');
  temple.login();
  assert.equal(temple.configs.get(343), 0, 'legacy quest state cannot set a world repair percentage');
  assert.equal(temple.configs.get(345), 0, 'sanctity is lost on logout (Wiki)');
  assert.ok((temple.configs.get(340) & 12) !== 0, 'old cured-NPC saves rebuild varp 340');

  const cured = setup('../plugins/quests/quests/ShadesOfMortton.Quest');
  const I = cured.core.ItemIdentifiers, N = cured.core.NpcIdentifiers;
  cured.quest.setStage(cured.player, 80);
  cured.give(I.SERUM_207_4_, 1);
  for (const fn of cured.hooks.itemOnNpc) fn({ player: cured.player, npcId: N.ULSQUIRE_SHAUNCY, itemId: I.SERUM_207_4_, handled: false });
  assert.equal(cured.configs.get(340) & 0b1111, 0b0011, '207 on Ulsquire sets partial bits 0+1, not permanent bits');
  assert.equal(cured.configs.get(340) & 0b11100000, 0, '207 does not set permanent or made bits');

  cured.give(I.SERUM_208_4_, 1);
  for (const fn of cured.hooks.itemOnNpc) fn({ player: cured.player, npcId: N.RAZMIRE_KEELGAN, itemId: I.SERUM_208_4_, handled: false });
  const multi = cured.configs.get(340);
  assert.equal(multi & 64, 64, '208 on Razmire sets native permanent bit 6');
  assert.equal(multi & 32, 0, '208 on Razmire does not set Ulsquire bit 5');
  assert.equal(multi & 0b1100, 0, '208 is not published as the 207 Razmire partial mask');
  assert.equal(multi & 128, 0, 'using 208 does not pretend the player sanctified it');

  cured.give(I.SERUM_208_4_, 1);
  for (const fn of cured.hooks.itemOnNpc) fn({ player: cured.player, npcId: N.ULSQUIRE_SHAUNCY, itemId: I.SERUM_208_4_, handled: false });
  assert.equal(cured.configs.get(340) & 32, 32, '208 on Ulsquire sets native permanent bit 5');
  assert.equal(cured.configs.get(340) & 64, 64, 'Razmire permanent bit survives the second use');

  const permanent = setup('../plugins/quests/quests/ShadesOfMortton.Quest');
  permanent.attrs.set('shades-of-mortton:perm-ulsquire', true);
  permanent.attrs.set('shades-of-mortton:perm-razmire', true);
  permanent.attrs.set('shades-of-mortton:made-perm-serum', true);
  permanent.login();
  const restored = permanent.configs.get(340);
  assert.equal(restored & 32, 32, 'login restores Ulsquire permanent bit 5');
  assert.equal(restored & 64, 64, 'login restores Razmire permanent bit 6');
  assert.equal(restored & 128, 128, 'login restores made_perm_serum bit 7');
  assert.equal(restored & 0b1111, 0, 'login does not invent a partial 207 mask');
});

test("Shades of Mort'ton first repair gives 1% repair and 3% sanctity at once", () => {
  const h = setup('../plugins/quests/quests/ShadesOfMortton.Quest');
  const I = h.core.ItemIdentifiers, O = h.core.ObjectIdentifiers;
  openFlamtaer(h);
  h.quest.setStage(h.player, 55);
  h.give(I.HAMMER, 1);
  h.give(I.LIMESTONE_BRICK, 1);
  h.give(I.PLANK, 1);
  h.give(I.SWAMP_PASTE, 5);
  const random = Math.random;
  Math.random = () => 0;
  try {
    h.object(O.BROKEN_WALL);
    firstBuild(h);
  } finally {
    Math.random = random;
  }
  refreshFlamtaer(h);
  assert.equal(h.configs.get(343), 1);
  assert.equal(h.configs.get(344), 4, 'one set is 800 of the pool, 5.3%, and the build spent 1%');
  assert.equal(h.configs.get(345), 3);
  h.setLocation(3505, 3314); // stepping away ends the building
  h.runTasks();
  refreshFlamtaer(h);
  assert.equal(h.configs.get(343), 1);
  assert.equal(h.configs.get(345), 3);
});

test("Shades of Mort'ton serums change the NPC for a while; Razmire's Trade options open his two stores", () => {
  const h = setup('../plugins/quests/quests/ShadesOfMortton.Quest');
  const I = h.core.ItemIdentifiers, N = h.core.NpcIdentifiers;
  h.quest.setStage(h.player, 55);
  const npc = () => ({ form: -1, setNpcTransformationId(id) { this.form = id; }, getNpcTransformationId() { return this.form; } });
  const use = (itemId, npcId, target) => {
    const event = { player: h.player, itemId, npcId, target, handled: false };
    for (const fn of h.hooks.itemOnNpc) fn(event);
    return event;
  };
  const razmire = npc();
  h.give(I.SERUM_207_4_, 1);
  use(I.SERUM_207_4_, N.AFFLICTED_RAZMIRE_, razmire);
  assert.equal(razmire.form, N.RAZMIRE_KEELGAN, 'serum 207 turns Razmire into his cured, tradeable NPC');
  h.runTasks();
  assert.equal(razmire.form, -1, 'a 207 cure wears off');
  const afflictedTalk = h.hooks.namedNpcs.find(({ name }) => name === 'Afflicted(Razmire)').actions['Talk-to'];
  h.quest.setStage(h.player, 85);
  let afflictedBoxes;
  const dialogueManager = h.player.getDialogueManager();
  h.player.getDialogueManager = () => ({
    ...dialogueManager,
    startDialogues(chain) { afflictedBoxes = [...chain.getDialogues().values()]; },
  });
  assert.equal(afflictedTalk({ player: h.player }), true, 'afflicted talk stops before the shop dialogue');
  assert.equal(afflictedBoxes.length, 2);
  assert.ok(afflictedBoxes.every((box) => box.getNpcId() === N.AFFLICTED_RAZMIRE_));
  assert.match(afflictedBoxes[0].getText(), /^[a-z']+( [a-z']+){0,5}$/);
  assert.equal(afflictedBoxes[1].getText(), "<col=0000ff>~ This person doesn't make any sense at all. ~");
  h.give(I.SERUM_208_4_, 1);
  use(I.SERUM_208_4_, N.AFFLICTED_RAZMIRE_, razmire);
  h.runTasks();
  assert.equal(razmire.form, -1);
  assert.equal(afflictedTalk({ player: h.player }), false, 'permanent cure falls through to normal talk');
  for (const fn of h.hooks.variants) fn({ player: h.player, npc: razmire, npcId: N.AFFLICTED_RAZMIRE_ });
  assert.equal(razmire.form, N.RAZMIRE_KEELGAN, 'Wiki: a 208-cured Razmire is cured again when talked to');

  const villager = npc();
  h.give(I.SERUM_207_4_, 1);
  assert.equal(use(I.SERUM_207_4_, N.AFFLICTED_3, villager).handled, true);
  assert.equal(villager.form, N.MORTTON_LOCAL_3);
  assert.match(h.messages.at(-1), /^You've been given /);

  const opened = [];
  const open = h.core.ShopManager.open;
  h.core.ShopManager.open = (player, shopId) => { opened.push(shopId); return true; };
  try {
    const razmireOptions = h.hooks.namedNpcs.find(({ name }) => name === 'Razmire Keelgan').actions;
    razmireOptions['Trade-General-Store']({ player: h.player, handled: false });
    razmireOptions['Trade-Builders-Store']({ player: h.player, handled: false });
  } finally {
    h.core.ShopManager.open = open;
  }
  assert.deepEqual(opened, [1294, 1293]);
});

test("Flamtaer bracelet: capture 1846's build lines, then Check and Break (issue 8081)", () => {
  const h = setup('../plugins/quests/quests/ShadesOfMortton.Quest');
  const I = h.core.ItemIdentifiers, O = h.core.ObjectIdentifiers;
  const CHARGES = 'shades-of-mortton:flamtaer-bracelet-charges';
  h.quest.setStage(h.player, 55);
  h.give(I.HAMMER, 1);
  // One material set is five builds.
  h.give(I.LIMESTONE_BRICK, 1);
  h.give(I.PLANK, 1);
  h.give(I.SWAMP_PASTE, 5);
  h.equipment.hands = I.FLAMTAER_BRACELET;
  h.attrs.set(CHARGES, 3);
  const spam = [];
  const sender = h.player.getPacketSender();
  h.player.getPacketSender = () => new Proxy(sender, {
    get: (target, key) => key === 'sendTypedMessage' ? (type, text) => { spam.push([type, text]); return target; } : target[key],
  });
  const random = Math.random;
  Math.random = () => 0;
  try {
    h.object(O.BROKEN_WALL);
    h.runTasks();
  } finally {
    Math.random = random;
  }
  const prefix = 'Your Flamtaer bracelet helps you build the temple quicker.';
  assert.deepEqual(spam.map(([type, text]) => [type, text]), [
    [h.core.ChatType.SPAM, `${prefix} It has 2 charges left.`],
    [h.core.ChatType.SPAM, `${prefix} It has 79 charges left.`],
    [h.core.ChatType.SPAM, `${prefix} It has 78 charges left.`],
  ], 'spam down to 2 left; a new bracelet starts at 80');
  assert.deepEqual(h.messages.filter((m) => m.startsWith(prefix)), [
    `${prefix} <col=ff0000>It has 1 charge left.</col>`,
    `${prefix} <col=ff0000>It then crumbles to dust.</col>`,
  ]);
  assert.equal(h.attrs.get(CHARGES), 78);

  const { actions } = h.hooks.namedItems.find((entry) => entry.name === 'Flamtaer bracelet');
  const bracelet = new h.core.Item(I.FLAMTAER_BRACELET, 1);
  actions.Check({ player: h.player, item: bracelet });
  assert.equal(h.messages.at(-1), 'Your flamtaer bracelet has 78 charges left.', "capture 1846's Check line");

  const inventory = new Inventory(h.player);
  h.player.getInventory = () => inventory;
  inventory.setItem(4, bracelet);
  const chains = [];
  h.player.getDialogueManager = () => ({ startDialogues: (chain) => chains.push(chain) });
  const entries = (chain) => [...chain.getDialogues().values()];
  assert.equal(actions.Break({ player: h.player, item: bracelet, slot: 4, interfaceId: h.core.Equipment.INVENTORY_INTERFACE_ID }), false,
    'the worn bracelet has no Break');
  assert.equal(chains.length, 0);
  actions.Break({ player: h.player, item: bracelet, slot: 4, interfaceId: 149 });
  const [question] = entries(chains[0]);
  assert.equal(question.getTitle(), 'Status: 78 charges left.');
  assert.deepEqual(question.getOptions(), ['Break the bracelet.', 'Cancel.']);
  question.execute(2);
  assert.equal(inventory.forSlot(4), bracelet, 'Cancel keeps the bracelet');
  question.execute(1);
  assert.equal(inventory.forSlot(4).getId(), -1, 'Break destroys the bracelet');
  assert.equal(h.attrs.get(CHARGES), 80, 'the next bracelet starts with all 80');
  assert.equal(entries(chains[1])[0].getText(),
    'The bracelet shatters. Your next flamtaer bracelet will start afresh from 80 charges.');
  const fresh = new h.core.Item(I.FLAMTAER_BRACELET, 1);
  inventory.setItem(4, fresh);
  actions.Break({ player: h.player, item: fresh, slot: 4, interfaceId: 149 });
  assert.equal(entries(chains[2])[0].getText(), 'The bracelet is fully charged. There would be no point in breaking it.');
  assert.equal(inventory.forSlot(4), fresh, 'a full bracelet is kept');
});

test('Shades of Mort\'ton reading the diary opens the captured book spread', () => {
  const h = setup('../plugins/quests/quests/ShadesOfMortton.Quest');
  const I = h.core.ItemIdentifiers;
  h.give(I.DIARY_2, 1);
  const event = { player: h.player, itemId: I.DIARY_2, option: 'Read', handled: false };
  for (const fn of h.hooks.itemActions) fn(event);
  assert.equal(event.handled, true);
  assert.equal(h.quest.getStage(h.player), 0, 'reading first asks to start the quest');
  const started = { player: h.player, stepId: 'eINek0', handled: false };
  h.emit('npc-dialogue:action', started);
  assert.equal(h.quest.getStage(h.player), 5);
  assert.ok(h.interfaces.includes(392), 'book 392 opens');
  assert.equal(h.strings.get((392 << 16) | 6), 'Diary of Herbi Flax');
  assert.equal(h.strings.get((392 << 16) | 44), '<col=000080> ~ Page 11 ~ ');
  assert.match(h.strings.get((392 << 16) | 45), /Some local townsfolk/);
  assert.equal(h.strings.get((392 << 16) | 62), 'The remains of a primitive');
  assert.match(h.strings.get((392 << 16) | 63), /temple to the north/);
});

test('Spirits of the Elid rope descent plays the captured camera, fade, tile and theme', () => {
  const h = setup('../plugins/quests/quests/SpiritsOfTheElid.Quest');
  const I = h.core.ItemIdentifiers, O = h.core.ObjectIdentifiers;
  h.give(I.ROPE, 1);
  // On the lasso tile (3371,3129) there is no step; the lasso's camera and fade come two ticks on (03019 571-573).
  h.setLocation(3371, 3129);
  const anims = [];
  h.player.performAnimation = (animation) => anims.push(animation.getId());
  // One world tick at a time: a task scheduled while a tick runs waits for the next.
  const ticks = (count) => {
    for (let i = 0; i < count; i++) {
      for (const task of [...h.tasks]) {
        if (--task.ticks > 0 || !h.tasks.includes(task)) continue;
        h.tasks.splice(h.tasks.indexOf(task), 1);
        task.run();
      }
    }
  };
  h.itemOnObject(I.ROPE, O.ROOT_3);
  assert.equal(h.cameras.length, 0, 'not yet');
  ticks(2);
  assert.deepEqual(h.cameras[0], ['move', 3368, 3134, 1175, { rate: 1, rate2: 200 }]);
  assert.deepEqual(h.cameras[1], ['look', 3372, 3130, 25, { rate: 1, rate2: 200 }]);
  assert.deepEqual(anims, [2910], 'the lasso with the camera (elid_rope_lasso)');
  assert.equal(h.subInterfaces.some(([kind, , id]) => kind === 'open' && id === 174), false, 'the fade waits for the climb');
  ticks(13);
  assert.deepEqual(anims, [2910, 2909], 'then the climb (elid_climb_rope)');
  assert.ok(h.subInterfaces.some(([kind, uid, id]) => kind === 'open' && uid === (161 << 16) | 1 && id === 174));
  assert.equal(h.player.getLocation().getX(), 3349);
  assert.equal(h.player.getLocation().getY(), 9536);
  assert.ok(h.songs.includes(462), 'Spirits of the Elid theme plays');
  assert.ok(h.cameras.some(([kind]) => kind === 'reset'));
  assert.ok(h.subInterfaces.some(([kind, uid]) => kind === 'close' && uid === (161 << 16) | 1));
});

test('Spirits of the Elid logout during the rope fade cancels the pending descent', () => {
  const h = setup('../plugins/quests/quests/SpiritsOfTheElid.Quest');
  const I = h.core.ItemIdentifiers, O = h.core.ObjectIdentifiers;
  h.give(I.ROPE, 1);
  h.setLocation(3371, 3132);
  h.itemOnObject(I.ROPE, O.ROOT_3);
  h.logout();
  h.runTasks(10);
  assert.equal(h.player.getLocation().getX(), 3371, 'logout does not teleport to the dungeon');
  assert.equal(h.player.getLocation().getY(), 3132);
  assert.equal(h.movement.blocked, false, 'logout restores movement');
  assert.ok(h.subInterfaces.some(([kind, uid]) => kind === 'close' && uid === (161 << 16) | 1), 'fade closes on logout');
  assert.ok(h.cameras.some(([kind]) => kind === 'reset'), 'camera resets on logout');
});

test('Tai Bwo Wannai Trio plays the captured Shaikahan hunt and delays progress until it ends', () => {
  const h = setup('../plugins/quests/quests/TaiBwoWannaiTrio.Quest');
  const N = h.core.NpcIdentifiers;
  h.quest.setStage(h.player, 3);
  h.attrs.set('quest.tai_bwo_wannai_trio.tamayu', 2);
  h.setLocation(2845, 3046);
  const watch=h.action(N.TAMAYU, 'cMkbX1');
  assert.equal(typeof watch.wait,'function');watch.wait(()=>{});
  assert.equal(h.attrs.get('quest.tai_bwo_wannai_trio.tamayu'), 2, 'progress waits for the scene');
  assert.equal(h.player.getLocation().getX(), 2520);
  assert.equal(h.player.getLocation().getY(), 4568);
  assert.equal(h.movement.blocked, true);
  assert.ok(h.spawned.some((npc) => npc.getId() === 4705));
  assert.ok(h.spawned.some((npc) => npc.getId() === 4709));
  assert.equal(h.spawned.length,2,'only Tamayu and his quarry appear at first');
  h.runTasks(1);
  assert.deepEqual(h.cameras[0], ['move', 2518, 4571, 350, { rate: 232, rate2: 232 }]);
  h.runTasks(24);
  assert.equal(h.attrs.get('quest.tai_bwo_wannai_trio.tamayu'), 2);
  h.runTasks(25);
  assert.equal(h.attrs.get('quest.tai_bwo_wannai_trio.tamayu'), 3);
  assert.equal(h.player.getLocation().getX(), 2845);
  assert.equal(h.player.getLocation().getY(), 3046);
  assert.ok(h.cameras.some(([kind]) => kind === 'reset'));

  h.attrs.set('quest.tai_bwo_wannai_trio.agility',4);
  h.attrs.set('quest.tai_bwo_wannai_trio.spear',7);
  const join=h.line(N.TAMAYU,'Very well, but you must not interfere.');
  assert.equal(typeof join.after,'function');join.after();
  assert.equal(h.player.getLocation().getX(), 2520);
  h.runTasks(14);
  assert.equal(h.player.getLocation().getX(), 2537);
  assert.ok(h.spawned.some((npc) => npc.getId() === 4706));
  h.runTasks(31);
  assert.ok(h.songs.includes(190));
  assert.equal(h.attrs.get('quest.tai_bwo_wannai_trio.tamayu'), 4);
  assert.equal(h.player.getLocation().getX(), 2845);
  assert.equal(h.player.getLocation().getY(), 3046);
});

test('Tai Bwo Wannai Trio hunt interruption cancels the scene without granting progress', () => {
  const h = setup('../plugins/quests/quests/TaiBwoWannaiTrio.Quest');
  const N = h.core.NpcIdentifiers;
  h.quest.setStage(h.player, 3);
  h.attrs.set('quest.tai_bwo_wannai_trio.tamayu', 2);
  h.setLocation(2845, 3046);
  const watch=h.action(N.TAMAYU, 'cMkbX1');
  assert.equal(typeof watch.wait,'function');watch.wait(()=>{});
  h.runTasks(10);
  assert.equal(h.attrs.get('quest.tai_bwo_wannai_trio.tamayu'), 2);
  h.logout();
  assert.equal(h.movement.blocked, false);
  assert.equal(h.player.getLocation().getX(), 2845);
  assert.equal(h.player.getLocation().getY(), 3046);
  h.runTasks(100);
  assert.equal(h.attrs.get('quest.tai_bwo_wannai_trio.tamayu'), 2, 'no progress after interruption');
});

test('Spirits ranging target routes the Shoot click across the channel', () => {
  const h = setup('../plugins/quests/quests/SpiritsOfTheElid.Quest');
  const route = { player: h.player, npcId: 4763, range: 1 };
  for (const fn of h.hooks.npcRoutes) fn(route);
  assert.equal(route.range, 10);
  const other = { player: h.player, npcId: 1, range: 1 };
  for (const fn of h.hooks.npcRoutes) fn(other);
  assert.equal(other.range, 1);
});

test('Spirits ranged target validates the real Shoot option and generic ranged ammo', () => {
  assert.equal(NpcDefinition.forId(4763).getActions()[1], 'Shoot');
  const prepare = (h) => {
    h.quest.setStage(h.player, 27);
    for (const fn of h.hooks.npcDeaths) fn({ killer: h.player, npcId: h.core.NpcIdentifiers.BLACK_GOLEM });
    h.setLocation(3375, 9556);
  };
  const shoot = (h, clickType = 2) => h.npcInteraction(4763, { npc: h.makeTarget(), clickType });

  let h = setup('../plugins/quests/quests/SpiritsOfTheElid.Quest');
  prepare(h);
  let event = shoot(h, 1);
  assert.equal(event.handled, false, 'a non-Shoot option cannot clear the channel');
  assert.notEqual(h.varbits.get(1451), 1);

  h = setup('../plugins/quests/quests/SpiritsOfTheElid.Quest');
  prepare(h);
  shoot(h);
  assert.match(h.messages.at(-1), /ranged weapon/);
  assert.notEqual(h.varbits.get(1451), 1);
  assert.equal(h.player.getLocation().getX(), 3375);

  h = setup('../plugins/quests/quests/SpiritsOfTheElid.Quest');
  prepare(h);
  h.equipment.weapon = h.core.ItemIdentifiers.MAGIC_SHORTBOW;
  shoot(h);
  assert.equal(h.messages.at(-1), "<col=ef1020>You'll need to equip some suitable arrows to use the bow you're holding.</col>");
  assert.notEqual(h.varbits.get(1451), 1);

  h = setup('../plugins/quests/quests/SpiritsOfTheElid.Quest');
  prepare(h);
  h.equipment.weapon = h.core.ItemIdentifiers.MAGIC_SHORTBOW;
  h.equipment.ammo = h.core.ItemIdentifiers.DRAGON_ARROW;
  shoot(h);
  assert.equal(h.messages.at(-1), "You can't use that ammo with your bow.");
  assert.notEqual(h.varbits.get(1451), 1);

  h = setup('../plugins/quests/quests/SpiritsOfTheElid.Quest');
  prepare(h);
  h.equipment.weapon = h.core.ItemIdentifiers.MAGIC_SHORTBOW;
  h.equipment.ammo = h.core.ItemIdentifiers.RUNE_ARROW;
  event = shoot(h);
  assert.equal(event.handled, true);
  assert.equal(h.varbits.get(1451), 1);
  assert.equal(h.player.__rangedShots, 1);
  assert.notEqual(h.player.getLocation().getX(), 3375);

  h = setup('../plugins/quests/quests/SpiritsOfTheElid.Quest');
  prepare(h);
  h.equipment.weapon = h.core.ItemIdentifiers.RUNE_KNIFE;
  event = shoot(h);
  assert.equal(event.handled, true, 'self-ammo thrown weapons use the weapon slot');
  assert.equal(h.varbits.get(1451), 1);
  assert.equal(h.player.__rangedShots, 1);

  h = setup('../plugins/quests/quests/SpiritsOfTheElid.Quest');
  h.quest.setStage(h.player, 10);
  h.setLocation(3375, 9556);
  h.equipment.weapon = h.core.ItemIdentifiers.MAGIC_SHORTBOW;
  h.equipment.ammo = h.core.ItemIdentifiers.RUNE_ARROW;
  event = shoot(h);
  assert.equal(event.handled, false, 'before the dungeon stage the target is inert');
  assert.notEqual(h.varbits.get(1451), 1);

  h = setup('../plugins/quests/quests/SpiritsOfTheElid.Quest');
  prepare(h);
  h.equipment.weapon = h.core.ItemIdentifiers.MAGIC_SHORTBOW;
  h.equipment.ammo = h.core.ItemIdentifiers.RUNE_ARROW;
  const target = h.makeTarget();
  target.getOwner = () => ({});
  event = h.npcInteraction(4763, { npc: target, clickType: 2 });
  assert.equal(event.handled, false, 'another owner target stays inert');
  assert.notEqual(h.varbits.get(1451), 1);
});

test('Spirits lost statuette reaches the recorded Genie recovery and re-trades in a full bag', () => {
  const h = setup('../plugins/quests/quests/SpiritsOfTheElid.Quest');
  const N = h.core.NpcIdentifiers, I = h.core.ItemIdentifiers;
  const inventory = new Inventory(h.player);
  h.player.getInventory = () => inventory;
  h.quest.setStage(h.player, 55);
  for (let i = 0; i < 27; i++) inventory.adds(I.SHARK, 1);
  inventory.adds(I.SOLE, 1);
  assert.equal(inventory.getFreeSlots(), 0);
  const variant = h.hooks.variants[0]({ player: h.player, npcId: N.GENIE_3 });
  assert.equal(variant, 'sole-split-talking-to-the-genie-after-losing-the-statuette');
  const raw = require('../data/definitions/npc-dialogues.json')['Spirits of the Elid']
    .variants[variant];
  assert.match(JSON.stringify(raw), /UDr1XL/);
  h.emit('npc-dialogue:action', { npcId: N.GENIE_3, stepId: 'UDr1XL' });
  assert.equal(inventory.getAmount(I.SOLE), 0);
  assert.equal(inventory.getAmount(I.STATUETTE_2), 1);
  assert.equal(h.quest.getStage(h.player), 55);
});

function realInventorySetup() {
  const h = setup('../plugins/quests/quests/TaiBwoWannaiTrio.Quest');
  const inventory = new Inventory(h.player);
  h.player.getInventory = () => inventory;
  h.quest.setStage(h.player, 4);
  return { h, inventory, I: h.core.ItemIdentifiers };
}

test("Tai completion delivers all 2,000 coins with a no-coin full bag and no duplicate", () => {
  const manager = require('../dist/game/entity/impl/grounditem/ItemOnGroundManager').ItemOnGroundManager;
  const original = manager.registers;
  const drops = [];
  manager.registers = (_player, item) => drops.push({ id: item.getId(), amount: item.getAmount() });
  try {
    const { h, inventory, I } = realInventorySetup();
    for (let i = 0; i < 28; i++) inventory.adds(I.SHARK, 1);
    assert.equal(inventory.getFreeSlots(), 0);
    { const box=h.action(h.core.NpcIdentifiers.TIMFRAKU,'kQApU7');box.after?.(); }
    assert.equal(h.quest.getStage(h.player), 6);
    assert.equal(inventory.getAmount(I.COINS), 0);
    assert.deepEqual(drops, [{id:I.COINS,amount:2000}]);
    assert.equal(drops.reduce((total, drop) => total + drop.amount, 0), 2000);
    { const box=h.action(h.core.NpcIdentifiers.TIMFRAKU,'kQApU7');box.after?.(); }
    assert.equal(drops.length, 1, 'completion reward is not repeated');
    assert.equal(drops.reduce((total, drop) => total + drop.amount, 0), 2000);
  } finally {
    manager.registers = original;
  }
});

test('Tai completion merges the extra coins into an existing stack and adds on one free slot', () => {
  const manager = require('../dist/game/entity/impl/grounditem/ItemOnGroundManager').ItemOnGroundManager;
  const original = manager.registers;
  const drops = [];
  manager.registers = (_player, item) => drops.push(item);
  try {
    let { h, inventory, I } = realInventorySetup();
    for (let i = 0; i < 27; i++) inventory.adds(I.SHARK, 1);
    inventory.adds(I.COINS, 100);
    assert.equal(inventory.getFreeSlots(), 0);
    { const box=h.action(h.core.NpcIdentifiers.TIMFRAKU,'kQApU7');box.after?.(); }
    assert.equal(drops.length, 0);
    assert.equal(inventory.getAmount(I.COINS), 2100);

    ({ h, inventory, I } = realInventorySetup());
    for (let i = 0; i < 27; i++) inventory.adds(I.SHARK, 1);
    assert.equal(inventory.getFreeSlots(), 1);
    { const box=h.action(h.core.NpcIdentifiers.TIMFRAKU,'kQApU7');box.after?.(); }
    assert.equal(drops.length, 0);
    assert.equal(inventory.getAmount(I.COINS), 2000);
  } finally {
    manager.registers = original;
  }
});


test("Shades: sanctity reaching 100% is reported once, and a build at 100% reports nothing (league task, rsprox 1846)", () => {
  /** One repair on a fresh player whose sanctity starts at `tenths`; the full-sanctity reports it heard. */
  const build = (tenths) => {
    const a = setup('../plugins/quests/quests/ShadesOfMortton.Quest');
    const I = a.core.ItemIdentifiers, O = a.core.ObjectIdentifiers;
    a.quest.setStage(a.player, 55);
    const full = [];
    a.hooks.custom.set("shades-of-mortton:full-sanctity", [(event) => full.push(event.player)]);
    a.attrs.set("shades-of-mortton:sanctity-tenths", tenths);
    for (const [id, count] of [[I.HAMMER, 1], [I.LIMESTONE_BRICK, 1], [I.PLANK, 1], [I.SWAMP_PASTE, 5]]) a.give(id, count);
    const random = Math.random;
    Math.random = () => 0; // the build roll succeeds
    try {
      a.object(O.BROKEN_WALL);
      firstBuild(a);
    } finally {
      Math.random = random;
    }
    return { sanctity: a.attrs.get("shades-of-mortton:sanctity-tenths"), full, player: a.player };
  };
  const short = build(960);
  assert.equal(short.sanctity, 990, "a build adds 3%");
  assert.deepEqual(short.full, [], "99% is not full");
  const crossing = build(990);
  assert.equal(crossing.sanctity, 1000);
  assert.deepEqual(crossing.full, [crossing.player], "reaching 100% reports it once");
  const already = build(1000);
  assert.equal(already.sanctity, 1000);
  assert.deepEqual(already.full, [], "already full: nothing to report");
});

// Separate registration contexts model separate server-world lifecycles, not
// two live worlds in one server process.
test("Shades repair registrations do not seed a new world from player saves", () => {
  const a = setup('../plugins/quests/quests/ShadesOfMortton.Quest');
  const b = setup('../plugins/quests/quests/ShadesOfMortton.Quest');
  const I = a.core.ItemIdentifiers, O = a.core.ObjectIdentifiers;
  openFlamtaer(a);
  a.quest.setStage(a.player, 55);
  for (const [id, count] of [[I.HAMMER, 1], [I.LIMESTONE_BRICK, 1], [I.PLANK, 1], [I.SWAMP_PASTE, 5]]) a.give(id, count);
  const random = Math.random;
  Math.random = () => 0; // the build roll succeeds
  try {
    a.object(O.BROKEN_WALL);
    firstBuild(a);
  } finally {
    Math.random = random;
  }
  refreshFlamtaer(a);
  assert.equal(a.configs.get(343), 1);
  b.quest.setStage(b.player, 60);
  b.attrs.set('shades-of-mortton:temple-repaired', 84);
  b.attrs.set('shades-of-mortton:temple-sanctity', 31);
  b.login();
  assert.equal(b.configs.get(343), 0, 'old personal repair does not seed this world');
  assert.equal(b.configs.get(345), 0, 'old saved sanctity is dropped: sanctity is lost on logout (Wiki)');
  assert.equal(b.quest.getStage(b.player), 60, 'prior altar eligibility remains personal');
  a.login();
  assert.equal(a.configs.get(343), 1, 'the first registration retains its own repair state');
});

test("Shades repair fans out between real world players and preserves personal state", t => {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const core = PluginManager.getCoreApi();
  const { World, TaskManager, ItemIdentifiers: I, ObjectIdentifiers: O } = core;
  const priorBots = process.env.DISABLE_PLAYER_BOTS;
  const originalSubmit = TaskManager.submit;
  const tasks = new Set(), actors = [];
  let started = false;
  t.after(() => {
    try {
      for (const p of actors) {
        TaskManager.cancelTasks(p);
        if (p.isRegistered()) World.getPlayers().removes(p);
      }
      if (started) PluginManager.emitServerShutdown({});
    } finally {
      for (const task of tasks) task.stop();
      TaskManager.submit = originalSubmit;
      if (priorBots === undefined) delete process.env.DISABLE_PLAYER_BOTS;
      else process.env.DISABLE_PLAYER_BOTS = priorBots;
    }
  });
  process.env.DISABLE_PLAYER_BOTS = '1';
  TaskManager.submit = function (...args) {
    if (args[0]) tasks.add(args[0]);
    return originalSubmit.apply(this, args);
  };
  PluginManager.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3506, 3316);
  started = true; // shutdown also owns a partially completed startup
  PluginManager.emitServerStartup({});
  World.process();
  const quest = runtime.getRegisteredQuests().filter(q => q.key === 'shades_of_mortton').at(-1);
  assert.ok(quest, 'the real plugin registered the Shades quest');
  function actor(name) {
    const channel = {kind:'test', remoteAddress:'127.0.0.1', isOpen:()=>true,
      send:()=>true, close(){}, onData(){}, onError(){}, onClose(){}};
    const player = new Player(new PlayerSession(channel));
    const configs = new Map(), sender = player.getPacketSender();
    const sendConfig = sender.sendConfig.bind(sender);
    sender.sendConfig = (id, value) => { configs.set(id, value); return sendConfig(id, value); };
    player.setUsername(name);
    player.setAttribute('bot-skip-persistence', true);
    player.setLocation(new core.Location(3506, 3315, 0));
    const skills = player.getSkillManager();
    skills.setMaxLevels(core.Skill.CRAFTING, 20, false);
    skills.setExperience(core.Skill.CRAFTING, core.SkillManager.getExperienceForLevel(20));
    skills.setCurrentLevel(core.Skill.CRAFTING, 20, false);
    actors.push(player); // cleanup is installed before the actual onAdd/login
    assert.equal(World.getPlayers().add(player), true);
    assert.equal(World.getPlayers().get(player.getIndex()), player);
    player.needsPlacement = false;
    return { player, configs };
  }
  const a = actor('shadesrepaira'), b = actor('shadesrepairb');
  const random = Math.random;
  Math.random = () => 0; // every build roll succeeds
  t.after(() => { Math.random = random; });
  const atWall = new core.Location(3506, 3315, 0), aside = new core.Location(3506, 3313, 0);
  quest.setStage(a.player, 55);
  quest.setStage(b.player, 55);
  b.player.setAttribute('shades-of-mortton:temple-sanctity', 11);
  for (const f of [a, b]) PluginManager.emitPlayerLogin({ player:f.player, username:f.player.getUsername(), isNewAccount:false });
  assert.equal(a.configs.get(343), 0);
  assert.equal(b.configs.get(343), 0, 'both online players start in the same unbuilt world');
  assert.equal(b.configs.get(345), 0, 'sanctity is lost on logout (Wiki), so an old saved value is not restored');
  const inventory = a.player.getInventory();
  for (const [id, count] of [[I.HAMMER, 1], [I.LIMESTONE_BRICK, 1], [I.PLANK, 1], [I.SWAMP_PASTE, 5]]) {
    inventory.add(new core.Item(id, count), true);
    assert.equal(inventory.getAmount(id), count);
  }
  const wallLocation = new core.Location(3506, 3316, 0);
  const wall = new core.GameObject(O.BROKEN_WALL, wallLocation, 10, 0, null);
  const repair = (player = a.player) => PluginManager.emitObjectInteraction({player, object:wall,
    objectId:wall.getId(), clickType:1, location:wallLocation, handled:false});
  const resources = (f) => Math.floor(f.player.getAttribute('shades-of-mortton:temple-resources'));
  const sanctity = (f) => Math.floor(f.player.getAttribute('shades-of-mortton:sanctity-tenths') / 10);
  /** Long enough for the status of everyone at the temple to be sent (every 4 ticks). */
  const refresh = () => { for (let i = 0; i < 5; i++) World.process(); };
  const firstAttempt = () => { for (let i = 0; i < 3; i++) World.process(); };
  // The first attempt comes 3 ticks after the click: its build takes the set (800 units, 5.3%) and spends 1%.
  assert.equal(repair(), true, 'registered object handler receives the repair action');
  firstAttempt();
  for (const id of [I.LIMESTONE_BRICK, I.PLANK, I.SWAMP_PASTE]) assert.equal(inventory.getAmount(id), 0);
  assert.equal(inventory.getAmount(I.HAMMER), 1);
  assert.equal(resources(a), 4, 'the set became 5.3% resources, 1% of it built');
  assert.equal(sanctity(a), 3);
  assert.equal(b.configs.get(345), 0, 'observer sanctity is not the contributor sanctity');
  assert.equal(quest.getStage(b.player), 55, 'observation grants no quest progress');
  a.player.setLocation(aside); // stepping away ends the build loop
  refresh();
  assert.equal(a.configs.get(344), 4);
  assert.equal(b.configs.get(343), 1, 'online observer receives the shared percentage');
  assert.equal(a.configs.get(345), 3, 'only the contributor gains sanctity');
  assert.equal(a.configs.get(343), 1, 'nobody is building any more');
  assert.equal(b.configs.get(345), 0);

  const peerInventory = b.player.getInventory();
  for (const [id, count] of [[I.HAMMER, 1], [I.LIMESTONE_BRICK, 1], [I.PLANK, 1], [I.SWAMP_PASTE, 5]]) {
    peerInventory.add(new core.Item(id, count), true);
    assert.equal(peerInventory.getAmount(id), count);
  }
  assert.equal(repair(b.player), true, 'the peer contributes through the same registered handler');
  firstAttempt();
  for (const id of [I.LIMESTONE_BRICK, I.PLANK, I.SWAMP_PASTE]) assert.equal(peerInventory.getAmount(id), 0);
  assert.equal(peerInventory.getAmount(I.HAMMER), 1);
  b.player.setLocation(aside);
  assert.equal(sanctity(b), 3);
  refresh();
  assert.equal(a.configs.get(343), 2);
  assert.equal(b.configs.get(343), 2, 'both contributions accumulate in the same world');
  assert.equal(a.configs.get(345), 3);
  assert.equal(b.configs.get(345), 3);

  assert.equal(World.getPlayers().removes(b.player), true);
  a.player.setLocation(atWall);
  assert.equal(repair(), true, 'a builds from the resources left in their pool');
  firstAttempt();
  a.player.setLocation(aside);
  refresh();
  assert.equal(a.configs.get(343), 3);
  assert.equal(a.configs.get(344), 3);
  assert.equal(b.configs.get(343), 2, 'offline observers do not receive fan-out');
  assert.equal(World.getPlayers().add(b.player), true);
  b.player.needsPlacement = false;
  PluginManager.emitPlayerLogin({ player:b.player, username:b.player.getUsername(), isNewAccount:false });
  assert.equal(b.configs.get(343), 3, 'login sends the current world state');
  assert.equal(b.configs.get(345), 0, 'logging out lost the peer\'s sanctity');
  assert.equal(b.configs.get(344), 4, 'resources are kept across logout');
  assert.equal(quest.getStage(b.player), 55);

  // A click lasts 25 attempts, so the wall is clicked again when it is over.
  a.player.getEquipment().setItem(core.Equipment.HANDS_SLOT, new core.Item(I.FLAMTAER_BRACELET));
  a.player.setLocation(atWall);
  for (let i = 0; i < 600 && a.configs.get(343) < 100; i++) {
    a.player.getPacketSender().sendInterfaceRemoval(true); // a Crafting level's box holds the status back
    if (i % 110 === 0) {
      a.player.setAttribute('shades-of-mortton:temple-resources', 100);
      assert.equal(repair(), true);
    }
    World.process();
  }
  a.player.setLocation(aside);
  refresh();
  assert.equal(a.configs.get(343), 100);
  assert.equal(b.configs.get(343), 100);
  assert.equal(quest.getStage(a.player), 60, 'the eligible contributor receives their own quest credit');
  assert.equal(quest.getStage(b.player), 55, 'a shared 100 percent does not grant observer quest credit');
  assert.equal(b.configs.get(345), 0);
});

test('Spirits dungeon doors and cleared channels leave a route back outside', () => {
  const h = setup('../plugins/quests/quests/SpiritsOfTheElid.Quest');
  const O = h.core.ObjectIdentifiers, I = h.core.ItemIdentifiers;
  const at = () => [h.player.getLocation().getX(), h.player.getLocation().getY(), h.player.getLocation().getZ()];
  h.quest.setStage(h.player, 27);
  h.setLocation(3370, 9553);
  h.emit('door:toggle', { objectId: O.DOOR_245 });
  const black = h.spawned.find((npc) => npc.getId() === h.core.NpcIdentifiers.BLACK_GOLEM);
  assert.ok(black, 'the north-eastern door creates its guardian');
  assert.deepEqual([black.def.x, black.def.y, black.def.z], [3371, 9553, 0], 'the guardian stays on the reachable corridor side');
  h.equipment.body = I.ROBE_OF_ELIDINIS;
  h.equipment.leg = I.ROBE_OF_ELIDINIS_2;
  h.give(I.ANCESTRAL_KEY, 1);
  h.give(I.BALLAD, 1);

  h.setLocation(3349, 9536);
  h.emit('door:toggle', { objectId: O.DOOR_250 });
  assert.deepEqual(at(), [3365, 9544, 0], 'enter the corridor through the ancestral doors');
  h.emit('door:toggle', { objectId: O.DOOR_250 });
  assert.deepEqual(at(), [3349, 9536, 0], 'the inner side returns to the entrance');

  for (const fn of h.hooks.npcDeaths) fn({ killer: h.player, npcId: h.core.NpcIdentifiers.WHITE_GOLEM });
  h.setLocation(3365, 9538);
  h.object(10399);
  assert.equal(h.varbits.get(1450), 1);
  assert.deepEqual(at(), [3365, 9544, 0], 'clearing the southern channel returns outside its own door');
  for (const fn of h.hooks.objects) fn({
    player: h.player, objectId: O.CAVE_EXIT_18, clickType: 1,
    definition: { getActions: () => ['Leave'] }, location: h.player.getLocation(),
  });
  assert.deepEqual(at(), [3371, 3129, 0], 'the root transport returns to its bank approach');
});
