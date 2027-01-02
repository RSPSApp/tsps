// Run after `yarn build`: node --test tests/gauntlet.test.cjs
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const { test, before } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Location } = require('../dist/game/model/Location');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');
const { GameObject } = require('../dist/game/entity/impl/object/GameObject');
const Shared = require('../plugins/minigames/gauntlet/Shared.Gauntlet');
const GauntletMap = require('../plugins/minigames/gauntlet/Map.Gauntlet');

let nativeApi, songQuest;
before(async () => {
  await CachePipeline.initialize();
  RegionManager.init();
  ObjectDefinition.init();
  Shared.bind({ core: PluginManager.getCoreApi() });
  // As on a members world, the minigame loads before the quest registration.
  nativeApi = PluginManager.createApi('GauntletQuestEntryTest');
  require('../plugins/minigames/gauntlet/Equipment.Gauntlet').register(nativeApi);
  require('../plugins/minigames/gauntlet/Lobby.Gauntlet')(nativeApi);
  require('../plugins/quests/quests/SongOfTheElves.Quest')(nativeApi);
  songQuest = require('../plugins/quests/QuestRuntime').questNamed('Song of the Elves');
  assert.ok(songQuest);
});

/** A seeded random, so a failing layout can be replayed. */
function seeded(seed) {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x80000000;
  };
}

/** How many tiles along a room's side lead into the next room. */
function openings(map, room, side) {
  let open = 0;
  for (let i = 0; i < GauntletMap.ROOM_TILES; i++) {
    const last = GauntletMap.ROOM_TILES - 1;
    const [x, y] = side.dx ? [side.dx > 0 ? last : 0, i] : [i, side.dy > 0 ? last : 0];
    const from = map.roomTile(room, x, y);
    if (RegionManager.canMove(from.getX(), from.getY(), from.getX() + side.dx, from.getY() + side.dy,
      from.getZ(), 1, 1, map)) open++;
  }
  return open;
}

test('the layout follows the Wiki: boss in the centre, start beside it, six demi-boss rooms on the rim', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { start, rooms } = GauntletMap.planLayout(seeded(seed));
    assert.equal(Math.abs(start.x - 3) + Math.abs(start.y - 3), 1, 'the start room is next to the boss room');
    assert.equal(rooms[3][3].special, 'boss');
    assert.equal(rooms[start.x][start.y].special, 'start');
    const demiBosses = rooms.flat().filter((room) => room.demiBoss);
    assert.equal(demiBosses.length, 6);
    for (const kind of ['bear', 'dragon', 'dark_beast']) {
      assert.equal(demiBosses.filter((room) => room.demiBoss === kind).length, 2, kind);
    }
    assert.ok(demiBosses.every((room) => GauntletMap.isDemiBossRoom(room.gridX, room.gridY)));
  }
});

test('every lit room opens into its neighbours and the maze is closed at its rim', () => {
  for (const corrupted of [false, true]) {
    const map = GauntletMap.createMap({ corrupted, random: seeded(7) });
    try {
      map.lightAll();
      for (const room of map.rooms.flat()) {
        for (const side of GauntletMap.SIDES) {
          const x = room.gridX + side.dx;
          const y = room.gridY + side.dy;
          const inside = x >= 0 && y >= 0 && x < GauntletMap.GRID && y < GauntletMap.GRID;
          const open = openings(map, room, side);
          assert.equal(open > 0, inside,
            `${corrupted ? 'corrupted ' : ''}${room.type} (${room.gridX}, ${room.gridY}) turned ${room.rotation}: ${side.name} has ${open} openings`);
        }
      }
    } finally {
      map.destroy();
    }
  }
});

test('only the start and boss rooms are drawn at first; lighting a room opens the way into it', () => {
  const map = GauntletMap.createMap({ random: seeded(3) });
  try {
    const start = map.room(map.start.x, map.start.y);
    assert.ok(start.lit && map.room(3, 3).lit);
    assert.equal(map.rooms.flat().filter((room) => room.lit).length, 2);
    const tile = map.startTile(seeded(1));
    assert.equal(RegionManager.getClipping(tile.getX(), tile.getY(), tile.getZ(), map) & RegionManager.BLOCKED_MASK, 0,
      'the start tile is open floor');

    // A side of the start room that leads away from the boss room.
    const side = GauntletMap.SIDES.find((s) => map.room(start.gridX + s.dx, start.gridY + s.dy)?.special == null);
    assert.equal(openings(map, start, side), 0, 'nothing past an unlit node');
    const version = map.getSceneVersion();
    assert.ok(map.lightRoom(start.gridX + side.dx, start.gridY + side.dy));
    assert.ok(map.getSceneVersion() > version, 'everyone inside is sent the new scene');
    assert.ok(openings(map, start, side) > 0);
    assert.equal(map.lightRoom(start.gridX + side.dx, start.gridY + side.dy), false, 'already lit');
  } finally {
    map.destroy();
  }
});

test('rooms are found from their tiles', () => {
  const map = GauntletMap.createMap({ random: seeded(5) });
  try {
    const room = map.room(2, 4);
    assert.equal(map.roomAt(map.roomTile(room, 0, 0)), room);
    assert.equal(map.roomAt(map.roomTile(room, 15, 15)), room);
    assert.equal(map.roomAt(new Location(3032, 6127, 1)), null);
  } finally {
    map.destroy();
  }
});

// ------------------------------------------------------------------ runs

const { TaskManager } = require('../dist/game/task/TaskManager');
const Run = require('../plugins/minigames/gauntlet/RunState.Gauntlet');
const Lobby = require('../plugins/minigames/gauntlet/Lobby.Gauntlet');
const RunHooks = require('../plugins/minigames/gauntlet/Run.Gauntlet');
const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');

const hooks = { objects: {}, items: {}, death: [], drops: [], teleports: [], login: [], variants: [], prompts: [] };
// The world's scoreboard totals go to a scratch file, not data/saves.
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const Scoreboard = require('../plugins/minigames/gauntlet/Scoreboard.Gauntlet');
const scoreboardFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gauntlet-')), 'scoreboard.json');
Scoreboard.useFile(scoreboardFile);

// Saves are recorded, not written.
const saves = [];
PluginManager.getCoreApi().GameConstants.PLAYER_PERSISTENCE = { save: (player) => saves.push(player.getUsername()), flush() {} };

/** A plugin NPC: enough of one for the maze to hold it. */
function fakeNpc(id, x, y, z) {
  const npc = {
    id, location: new Location(x, y, z), area: null, removed: false,
    getId: () => id,
    getLocation: () => npc.location,
    getSize: () => (id === 9021 || id === 9022 || id === 9023 || id === 9035 || id === 9036 || id === 9037 ? 5 : 1),
    hitpoints: 600, flags: new Set(), animations: [], transform: -1,
    getHitpoints: () => npc.hitpoints,
    setFlag(flag) { npc.flags.add(flag); },
    getMovementQueue: () => ({ setBlockMovement() { return this; }, reset() { return this; }, addSteps(tile) { npc.location = tile; } }),
    teleports: [],
    teleportInView(tile) { npc.location = tile; npc.teleports.push(tile); return npc; },
    performAnimation(animation) { npc.animations.push(animation.getId?.() ?? animation.id); },
    setPositionToFace() {},
    interacting: null,
    setMobileInteraction(target) { npc.interacting = target; return npc; },
    getInteractingMobile: () => npc.interacting,
    setNpcTransformationId(next) { npc.transform = next; },
    headIcon: -1,
    setHeadIcon(icon) { npc.headIcon = icon; },
    getPrivateArea: () => npc.area,
    setArea(area) { npc.area = area; },
    getArea: () => npc.area,
    isRegistered: () => !npc.removed,
    isPlayer: () => false,
    isNpc: () => true,
  };
  return npc;
}

const spawnedNpcs = [];

/** One fake plugin API for every unit, as the server gives them all the same one. */
function fakeApi() {
  return {
    core: PluginManager.getCoreApi(),
    persistAttribute() {},
    onObjectInteraction: (name, actions) => { hooks.objects[name] = { ...(hooks.objects[name] ?? {}), ...actions }; },
    onItemAction: (name, actions) => { hooks.items[name] = { ...(hooks.items[name] ?? {}), ...actions }; },
    onItemOnObject: (item, object, handler) => { hooks.itemOnObject = { ...(hooks.itemOnObject ?? {}), [`${item}|${object}`]: handler }; },
    onItemOnItem: (a, b, handler) => { hooks.itemOnItem = { ...(hooks.itemOnItem ?? {}), [`${a}|${b}`]: handler }; },
    onShouldDropItemsOnDeath: (handler) => hooks.drops.push(handler),
    onPlayerDeath: (handler) => hooks.death.push(handler),
    onCanTeleport: (handler) => hooks.teleports.push(handler),
    onPlayerLogout: handler => { (hooks.logout ??= []).push(handler); },
    onPlayerDisconnect: handler => { (hooks.disconnect ??= []).push(handler); },
    onCanAttack: (handler) => { (hooks.canAttackAll ??= []).push(handler); hooks.canAttack ??= handler; },
    onNpcHitModify: (handler) => { hooks.hitModify = handler; },
    onNpcBeforeDeath: (handler) => { hooks.npcBeforeDeath = handler; },
    onNpcDeath: (handler) => { hooks.npcDeathHandler = handler; },
    registerWeaponProfile() {},
    registerRangedAmmoHandler() {},
    registerCombatMethodResolver() {},
    onCustomEvent: (name, handler) => { hooks.custom = { ...(hooks.custom ?? {}), [name]: handler }; },
    onPlayerLogin: (handler) => hooks.login.push(handler),
    onNpcDialogueVariant: (handler) => hooks.variants.push(handler),
    sendMultiChatboxPrompt: (player, title, ...args) => hooks.prompts.push({ player, title, args }),
    getBonusManager: () => ({ update() {} }),
    getItemOnGroundManager: () => ({ registerLocation: (player, item, at, area, options) => {
      (hooks.ground ??= []).push(item.getId());
      (hooks.groundOptions ??= []).push({ id: item.getId(), options });
    } }),
    spawnNpc: ({ id, x, y, z }) => { const npc = fakeNpc(id, x, y, z); spawnedNpcs.push(npc); return npc; },
    removeNpc: (npc) => { npc.removed = true; },
    emitCustomEvent: (name, event) => PluginManager.emitCustomEvent(name, event),
  };
}

function bindHooks() {
  const api = fakeApi();
  Lobby(api);
  RunHooks(api);
  return api;
}

// Shards, dust, ore, bark and linum stack (as in the cache); everything else takes a slot each.
const STACKABLE = new Set([23866, 23867, 23824, 23830, 23904, 23858, 23877, 23878, 23876, 23837, 23838, 23836]);

/** A container of { id, amount } slots. */
function container(size) {
  const slots = new Array(size).fill(null);
  const self = {
    slots,
    getItems: () => slots.map((slot) => ({ getId: () => slot?.id ?? -1, getAmount: () => slot?.amount ?? 0, getMeta: () => slot?.meta })),
    setItems(items) { items.forEach((item,index)=>{ slots[index]=item.getId()>=0?{id:item.getId(),amount:item.getAmount(),meta:item.getMeta()}:null; }); return self; },
    getValidItems: () => slots.filter(Boolean).map((slot) => ({ getId: () => slot.id })),
    resetItems() { slots.fill(null); return self; },
    refreshItems() { return self; },
    adds(id, amount = 1) {
      const stack = STACKABLE.has(id) && slots.find((slot) => slot?.id === id);
      if (stack) stack.amount += amount;
      else if (STACKABLE.has(id)) slots[slots.indexOf(null)] = { id, amount };
      else for (let i = 0; i < amount; i++) slots[slots.indexOf(null)] = { id, amount: 1 };
      return self;
    },
    setItem(slot, item) {
      const id = item?.getId?.() ?? -1;
      slots[slot] = id > 0 ? { id, amount: 1 } : null;
      return self;
    },
    contains: (id) => slots.some((slot) => slot?.id === id),
    getAmount: (id) => slots.reduce((sum, slot) => sum + (slot?.id === id ? slot.amount : 0), 0),
    getFreeSlots: () => slots.filter((slot) => !slot).length,
    getAddableAmount: (item) => (item.getDefinition().isStackable()
      ? (slots.some((slot) => slot?.id === item.getId()) || slots.filter((slot) => !slot).length > 0 ? item.getAmount() : 0)
      : Math.min(item.getAmount(), slots.filter((slot) => !slot).length)),
    delete(id, amount = 1) {
      for (let i = 0; i < slots.length && amount > 0; i++) {
        if (slots[i]?.id !== id) continue;
        const taken = Math.min(amount, slots[i].amount);
        slots[i].amount -= taken;
        amount -= taken;
        if (slots[i].amount <= 0) slots[i] = null;
      }
      return self;
    },
    deleteAtSlot(slot, amount = 1) {
      if (!slots[slot]) return self;
      slots[slot].amount -= amount;
      if (slots[slot].amount <= 0) slots[slot] = null;
      return self;
    },
  };
  return self;
}

function fakePlayer(name = 'Tester') {
  const varbits = new Map();
  const attributes = new Map();
  const p = {
    messages: [], statements: [], scripts: [], interfaces: [], area: null, location: new Location(3032, 6127, 1),
    inventory: container(28), equipment: container(14), resets: 0,
    getUsername: () => name,
    getIndex: () => 1,
    isPlayer: () => true,
    isNpc: () => false,
    getAsPlayer: () => p,
    getLocation: () => p.location,
    moveTo(location) { p.location = location; },
    getArea: () => p.area,
    setArea(area) { p.area = area; },
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => p.inventory,
    getEquipment: () => p.equipment,
    getBanks: () => [],
    resetAttributes() { p.resets++; },
    sendMessage: (message) => p.messages.push(message),
    xp: {},
    animations: [],
    getSkillManager: () => ({
      addExperiences(skill, amount) { p.xp[skill.getName?.() ?? String(skill)] = (p.xp[skill.getName?.() ?? String(skill)] ?? 0) + amount; },
      getCurrentLevel: () => 99,
    }),
    performAnimation(animation) { p.animations.push(animation.getId?.() ?? animation.id); },
    getUpdateFlag: () => ({ flag() {} }),
    hp: 99, damage: [], prayers: [], graphics: [],
    getHitpoints: () => p.hp,
    getSize: () => 1,
    getPrivateArea: () => p.area,
    getPrayerActive: () => p.prayers,
    performGraphic(graphic) { p.graphics.push(graphic); },
    getQuickPrayers: () => ({ setEnabled() {} }),
    getCombat: () => ({
      reset() {},
      holdFullStall() { p.storageLocked = true; },
      releaseFullStall() { p.storageLocked = false; },
      getHitQueue: () => ({ addPendingDamage: (hits) => p.damage.push(...hits.map((hit) => hit.getDamage())) }),
    }),
    getMovementQueue: () => ({ reset() {}, setBlockMovement(blocked) { p.movementBlocked = blocked; } }),
    getDialogueManager: () => ({ startDialogues: (chain) => p.statements.push(chain) }),
    getPacketSender() {
      const sender = {
        sendVarbit: (id, value) => { varbits.set(id, value); return sender; },
        getVarbit: (id) => varbits.get(id) ?? 0,
        sendConfig: (id, value) => { varbits.set(`varp${id}`, value); return sender; },
        sendSubInterface: (uid, id) => { p.interfaces.push(id); return sender; },
        closeSubInterface: (uid) => { p.interfaces.push(-uid); return sender; },
        sendClientScript: (id, ...args) => { p.scripts.push([id, ...args]); return sender; },
        sendInterfaceScript: (id, args = []) => { p.scripts.push([id, ...args]); return sender; },
        sendCreationMenu: (menu) => { p.menu = menu; return sender; },
        // As the engine's: whatever is open closes, the make menu and a message box with it.
        sendInterfaceRemoval: () => { p.menu = null; p.statements.length = 0; return sender; },
        sendQuickPrayersState: () => sender,
        sendInterface: (id) => { p.interfaces.push(id); return sender; },
        sendString: (text, uid) => { (p.strings ??= new Map()).set(uid, text); return sender; },
        sendSound: (id) => { (p.sounds ??= []).push(id); return sender; },
        sendSoundEffect: (id, loops, delay) => { (p.effects ??= []).push([id, delay]); return sender; },
        sendTypedMessage: (type, text) => { p.messages.push(text); (p.typed ??= []).push([type, text]); return sender; },
      };
      return sender;
    },
    varbits,
  };
  return p;
}

function ticks(count) {
  for (let i = 0; i < count; i++) TaskManager.process();
}

function objectAt(map, room, id) {
  for (let x = 0; x < 16; x++) {
    for (let y = 0; y < 16; y++) {
      const object = map.getTemplateObjects(map.roomTile(room, x, y)).find((o) => o.getId() === id);
      if (object) return object;
    }
  }
  return null;
}

function interact(name, option, player, object) {
  return hooks.objects[name][option]({ player, object, objectId: object?.getId?.(), definition: object?.getDefinition?.() });
}

test('the Gauntlet Portal in Prifddinas lands two tiles south of where runs end, as captured', () => {
  bindHooks();
  const player = fakePlayer('Visitor');
  player.location = new Location(3228, 6116, 0);
  interact('Gauntlet Portal', 'Enter', player, null);
  ticks(3);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()], [3032, 6125, 1]);
});

test('the entrance requires Bryn and stores carried items before entering', () => {
  bindHooks();
  const player = fakePlayer('Entrant');
  player.setAttribute('quest.song_of_the_elves.stage', songQuest.completionValue);
  assert.equal(songQuest.isComplete(player), true);
  interact('The Gauntlet', 'Enter', player, null);
  assert.equal(Run.runOf(player), null, "Bryn hasn't been spoken to");
  assert.equal(hooks.variants[0]({ player, npcId: 9020 }), 'first-time-talking-to-him');
  assert.equal(hooks.variants[0]({ player, npcId: 9020 }), null, 'only the first time');
  player.inventory.adds(995);
  interact('The Gauntlet', 'Enter', player, null);
  assert.ok(Run.runOf(player), 'carried items are accepted and stored');
  Run.runOf(player).end('exit', { fade: false });
  assert.equal(player.inventory.getAmount(995), 1, 'the original coins are still carried');
  player.inventory.resetItems();
  interact('The Gauntlet', 'Enter-corrupted', player, null);
  assert.equal(Run.runOf(player), null, 'Corrupted needs a completion first');
  interact('The Gauntlet', 'Enter', player, null);
  const run = Run.runOf(player);
  assert.ok(run);
  assert.ok(saves.includes('Entrant'), 'saved before entering');
  run.end('exit', { fade: false });
});

// PluginManager's named interaction seam is exercised directly; this is not scene routing.
function questEntrant(t, name, complete, errors) {
  let player;
  t.after(() => {
    const run = player && Run.runOf(player);
    try {
      if (run) run.end('exit', { fade: false });
    } finally {
      try {
        if (run) {
          TaskManager.cancelTasks(run);
          run.map.destroy();
        }
      } finally {
        if (player) TaskManager.cancelTasks(player);
      }
    }
    if (run) assert.equal(run.map.isDestroyed(), true, 'the allocated instance is released');
    assert.equal(errors.length, 0, 'no native hook or cleanup errors');
  });
  const sender = new Proxy({}, { get: (_target, key) =>
    key === 'getVarbit' || key === 'getVarp' ? () => 0 : () => sender });
  const original = new Player(null);
  original.setUsername(name);
  original.getPacketSender = () => sender;
  songQuest.setStage(original, complete ? songQuest.completionValue : songQuest.startedValue);
  const save = PlayerSave.fromPlayer(original);
  assert.equal(save.attributes['quest.song_of_the_elves.stage'], songQuest.getStage(original));
  player = new Player(null);
  player.setUsername(name);
  player.getPacketSender = () => sender;
  save.applyToPlayer(player);
  assert.equal(songQuest.isComplete(player), complete, 'quest state survives a real PlayerSave round trip');
  player.setAttribute(Lobby.ATTR_SPOKEN_TO_BRYN, true);
  // The Corrupted option must already be unlocked to make quest refusal causal.
  player.setAttribute(Run.ATTR_STATS, { completions: { regular: 1, corrupted: 0 } });
  player.setLocation(new Location(3032, 6127, 1));
  player.setRegistered(true);
  player.needsPlacement = false;
  return player;
}

function nativeEntrance(player, clickType) {
  const id = PluginManager.getCoreApi().CacheDefinitions.getLocId('gauntlet_entrance_hm_enabled');
  assert.equal(id, 36084);
  const definition = ObjectDefinition.forId(id);
  assert.equal(definition.getName(), 'The Gauntlet');
  assert.equal(definition.getInteractions()[clickType - 1], clickType === 1 ? 'Enter' : 'Enter-corrupted');
  const object = new GameObject(id, player.getLocation(), 10, 0, null);
  return PluginManager.emitObjectInteraction({ player, object, definition, objectId: id, clickType, handled: false });
}

for (const [mode, clickType] of [['regular', 1], ['corrupted', 2]]) {
  test(`a saved incomplete Song of the Elves blocks ${mode} entry before creating a run`, (t) => {
    const errors = [], report = console.error;
    t.mock.method(console, 'error', (...args) => { errors.push(args); report(...args); });
    const player = questEntrant(t, `incomplete-${mode}`, false, errors);
    Shared.bind(nativeApi);
    assert.equal(Run.hasCompleted(player), true);
    assert.equal(player.getInventory().getValidItems().length, 0);
    assert.equal(player.getEquipment().getValidItems().length, 0);
    const location = player.getLocation();
    const saveCount = saves.length;
    assert.equal(TaskManager.hasActiveTask(player), false);
    assert.equal(nativeEntrance(player, clickType), true);
    assert.equal(Run.runOf(player) === null, true, 'no run is allocated');
    assert.equal(player.getDialogueManager().getCurrent()?.getText(),
      'You need to complete Song of the Elves to enter the Gauntlet.');
    assert.equal(player.getAttribute(Run.ATTR_RUN), undefined);
    assert.equal(saves.length, saveCount);
    assert.equal(TaskManager.hasActiveTask(player), false);
    assert.equal(player.getArea(), null);
    assert.equal(player.getLocation(), location);
    assert.equal(player.getInventory().getValidItems().length, 0);
    assert.equal(player.getEquipment().getValidItems().length, 0);
    assert.equal(errors.length, 0);
  });

  test(`a saved completed Song of the Elves permits ${mode} entry`, (t) => {
    const errors = [], report = console.error;
    t.mock.method(console, 'error', (...args) => { errors.push(args); report(...args); });
    const player = questEntrant(t, `completed-${mode}`, true, errors);
    Shared.bind(nativeApi);
    assert.equal(Run.hasCompleted(player), true);
    assert.equal(nativeEntrance(player, clickType), true);
    const run = Run.runOf(player);
    assert.equal(run?.mode, mode);
    assert.equal(player.getAttribute(Run.ATTR_RUN), mode);
    assert.ok(saves.includes(player.getUsername()));
    assert.equal(errors.length, 0);
  });
}

test('a run starts with the Wiki kit and the timer, and lighting a node opens the next room', () => {
  bindHooks();
  const player = fakePlayer('Runner');
  const run = Run.startRun(player, { random: seeded(11) });
  try {
    ticks(3);
    assert.equal(player.getArea(), run.map);
    assert.equal(run.map.roomAt(player.getLocation()), run.map.room(run.map.start.x, run.map.start.y));
    assert.ok(player.equipment.contains(I.CRYSTAL_SCEPTRE), 'the sceptre is wielded');
    for (const id of [I.CRYSTAL_AXE_3, I.CRYSTAL_PICKAXE_3, I.CRYSTAL_HARPOON_3, I.PESTLE_AND_MORTAR_3, I.TELEPORT_CRYSTAL]) {
      assert.ok(player.inventory.contains(id), `starts with ${id}`);
    }
    assert.ok(player.interfaces.includes(637), 'the timer overlay');
    assert.deepEqual(player.scripts.find(([id]) => id === 2914), [2914, 1000], '10 minutes');
    assert.equal(player.varbits.get(9178), 1, 'the maze map');

    const start = run.map.room(run.map.start.x, run.map.start.y);
    const away = GauntletMap.SIDES.find((side) => !run.map.room(start.gridX + side.dx, start.gridY + side.dy)?.special
      && run.map.room(start.gridX + side.dx, start.gridY + side.dy));
    const node = [36101, 36102].map((id) => {
      for (let i = 0; i < 16; i++) {
        const x = away.dx > 0 ? 14 : away.dx < 0 ? 0 : i;
        const y = away.dy > 0 ? 14 : away.dy < 0 ? 0 : i;
        const found = run.map.getTemplateObjects(run.map.roomTile(start, x, y)).find((o) => o.getId() === id);
        if (found) return found;
      }
      return null;
    }).find(Boolean);
    assert.ok(node, `a node on the ${away.name} side`);
    interact('Node', 'Light', player, node);
    const next = run.map.room(start.gridX + away.dx, start.gridY + away.dy);
    assert.ok(next.lit, 'the room past the node is lit');
    assert.equal(player.varbits.get(9240 + next.gridY * 7 + next.gridX), 1);
  } finally {
    run.end('exit', { fade: false });
  }
});

test('running out of time takes you to the Hunllef; the barrier then offers Escape, which ends the run', () => {
  bindHooks();
  const player = fakePlayer('Slowpoke');
  const run = Run.startRun(player, { corrupted: true, random: seeded(2) });
  // In 3 ticks after the fade-out starts (rsprox 3276 ticks 11076-11079), and the timer's first tick the one after.
  ticks(4);
  assert.equal(run.prepLeft, 750 - 1, 'Corrupted: 7 minutes 30');
  run.prepLeft = 2;
  ticks(2);
  assert.equal(run.stage, 'boss');
  assert.ok(run.inArena(player.getLocation()), 'dragged into the boss room');
  assert.equal(player.varbits.get(9177), 1, 'the barrier turns to Escape');
  const barrier = objectAt(run.map, run.map.room(3, 3), 37337);
  assert.ok(barrier, 'the corrupted barrier');
  interact('Barrier', 'Escape', player, barrier);
  ticks(3);
  assert.equal(Run.runOf(player), null);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()], [3032, 6127, 1]);
  assert.equal(player.inventory.getValidItems().length + player.equipment.getValidItems().length, 0, 'nothing leaves');
  assert.equal(player.varbits.get(9177), 0);
  assert.ok(run.map.isDestroyed(), 'the maze is gone');
});

test('dying, teleporting and logging out are handled by the run', () => {
  bindHooks();
  const player = fakePlayer('Unlucky');
  const run = Run.startRun(player, { random: seeded(4) });
  ticks(3);
  const teleport = { player, allow: null };
  hooks.teleports[0](teleport);
  assert.equal(teleport.allow, false, 'teleports are blocked inside');
  const drop = { player, shouldDrop: null };
  hooks.drops[0](drop);
  assert.equal(drop.shouldDrop, false);
  const death = { player, handled: false };
  hooks.death[0](death);
  assert.ok(death.handled);
  assert.equal(Run.runOf(player), null);
  assert.equal(player.getLocation().getX(), 3032);
  assert.ok(player.messages.includes('Oh dear, you are dead!'));
  assert.equal(Run.statsOf(player).deaths.regular, 1);

  const second = Run.startRun(player, { random: seeded(5) });
  ticks(3);
  second.map.leave(player, true);
  assert.equal(Run.runOf(player), null, 'logging out ends the run');
  assert.equal(player.getLocation().getX(), 3032, 'saved in the lobby');
  assert.equal(player.inventory.getValidItems().length, 0);
});

test('passing the barrier from its corridor starts the fight and lands on the arena floor', () => {
  bindHooks();
  const player = fakePlayer('Eager');
  const run = Run.startRun(player, { random: seeded(8) });
  try {
    ticks(3);
    const boss = run.map.room(3, 3);
    // The west barrier (37339 at 1,7, two tiles tall): its corridor tile is (0, 7).
    const barrier = run.map.getTemplateObjects(run.map.roomTile(boss, 1, 7)).find((o) => o.getId() === 37339);
    assert.ok(barrier);
    player.moveTo(run.map.roomTile(boss, 0, 7));
    assert.equal(run.inArena(player.getLocation()), false);
    interact('Barrier', 'Quick-pass', player, barrier);
    assert.equal(run.stage, 'boss');
    assert.ok(run.inArena(player.getLocation()), 'two tiles in, on the floor');
    assert.equal(RegionManager.getClipping(player.getLocation().getX(), player.getLocation().getY(), 1, run.map) & RegionManager.BLOCKED_MASK, 0);
  } finally {
    run.end('exit', { fade: false });
  }
});

// ------------------------------------------------------------------ preparing

const Items = require('../plugins/minigames/gauntlet/Items.Gauntlet');
const Resources = require('../plugins/minigames/gauntlet/Resources.Gauntlet');
const Prep = require('../plugins/minigames/gauntlet/Prep.Gauntlet');

function bindPrep() {
  Prep(bindHooks());
}

function startedRun(name, options = {}) {
  const player = fakePlayer(name);
  const run = Run.startRun(player, options);
  ticks(3);
  return { player, run };
}

test('lit rooms are stocked on their pads, and their nodes on both sides light up', () => {
  bindPrep();
  let stocked = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const { player, run } = startedRun(`Stocker${seed}`, { random: seeded(seed) });
    try {
      run.map.lightAll();
      for (const room of run.map.rooms.flat()) {
        if (room.special) continue;
        run.lightRoom(room.gridX, room.gridY); // already lit by lightAll: no second stocking
        const placed = Resources.stockRoom(run.map, room, seeded(seed * 100 + room.gridX * 7 + room.gridY));
        const pads = Resources.nodePads(room);
        const taken = new Set();
        for (const { key, object } of placed) {
          stocked++;
          const origin = run.map.roomTile(room, 0, 0);
          const x = object.getLocation().getX() - origin.getX();
          const y = object.getLocation().getY() - origin.getY();
          const slack = 2 - Resources.RESOURCES[key].size;
          const pad = pads.find((spot) => x >= spot.x && x <= spot.x + slack && y >= spot.y && y <= spot.y + slack);
          assert.ok(pad && !taken.has(pad), `${key} on a pad of its own (${x}, ${y})`);
          taken.add(pad);
          const clip = RegionManager.getClipping(object.getLocation().getX(), object.getLocation().getY(), 1, run.map);
          assert.notEqual(clip & 0x100, 0, `${key} blocks its tile`);
        }
      }
      // The passage between the start and boss rooms is lit on the start room's side.
      const start = run.map.room(run.map.start.x, run.map.start.y);
      const litNodes = run.map.getObjects().filter((o) => [36103, 36104].includes(o.getId())
        && run.map.roomAt(o.getLocation()) === start);
      assert.ok(litNodes.length >= 1, 'lit nodes beside the boss room');
    } finally {
      run.end('exit', { fade: false });
    }
  }
  assert.ok(stocked > 50, `rooms hold resources (${stocked})`);
});

/** A resource node placed in the start room, for gathering tests. */
function placeNode(run, id, x = 5, y = 9) {
  const room = run.map.room(run.map.start.x, run.map.start.y);
  const node = new (PluginManager.getCoreApi().GameObject)(id, run.map.roomTile(room, x, y), 10, 0, run.map);
  PluginManager.getCoreApi().ObjectManager.register(node, true);
  return node;
}

const nodeAt = (run, node) => run.map.getObjects().find((o) => o.getLocation().equals(node.getLocation()));
const noShards = () => 0.99;

test('a deposit gives its 3 ore a tick after the swing and every 3 ticks after, with 10 XP each (rsprox, Wiki)', () => {
  bindPrep();
  const { player, run } = startedRun('Miner', { random: seeded(21) });
  try {
    const deposit = placeNode(run, 36064);
    player.inventory.delete(I.CRYSTAL_PICKAXE_3, 1);
    player.statements.length = 0;
    interact('Crystal Deposit', 'Mine', player, deposit);
    assert.equal(player.inventory.getAmount(23877), 0, 'no pickaxe, no ore');
    assert.equal(player.messages.at(-1), 'You need a pickaxe to mine this rock.', 'a chat message (local 1000628)');
    assert.equal(player.statements.length, 0, 'not a message box');
    player.inventory.adds(I.CRYSTAL_PICKAXE_3);
    Resources.gather(run, player, deposit, noShards);
    assert.equal(player.messages.at(-1), 'You swing your pick at the rock.');
    player.sounds = [];
    const yields = [];
    for (let tick = 1; tick <= 8; tick++) {
      ticks(1);
      yields.push(player.inventory.getAmount(23877));
    }
    assert.deepEqual(yields, [1, 1, 1, 2, 2, 2, 3, 3], 'ticks 1, 4 and 7');
    assert.deepEqual(player.sounds, [3600, 3600, 3600], 'synth 3600 with each ore');
    assert.equal(player.messages.at(-1), 'You mine the last of the salvageable ore from the rock.');
    assert.equal(nodeAt(run, deposit)?.getId(), 36065, 'the depleted deposit');
    assert.equal(player.xp.Mining ?? player.xp.MINING ?? Object.values(player.xp)[0], 30, '10 XP an ore');
    assert.equal(player.animations.at(-1), -1, 'the last yield stops the animation');
  } finally {
    run.end('exit', { fade: false });
  }
});

test('each ore, bark and fish counts towards the ore, logs and fish trackers; linum does not (local 1000628)', () => {
  bindPrep();
  const { player, run } = startedRun('Tracker', { random: seeded(24) });
  const api = Shared.api();
  const original = api.emitCustomEvent;
  const counted = [];
  api.emitCustomEvent = (name, event) => {
    if (/^(mining:count-ore|woodcutting:count-log|fishing:count-fish)$/.test(name)) counted.push([name, event.player === player, event.amount]);
    return original(name, event);
  };
  try {
    for (const [id, x] of [[36064, 5], [36066, 7], [36068, 9], [36072, 11]]) {
      Resources.gather(run, player, placeNode(run, id, x, 9), noShards);
      ticks(12);
    }
  } finally {
    api.emitCustomEvent = original;
    run.end('exit', { fade: false });
  }
  assert.deepEqual(counted, [
    ...new Array(3).fill(['mining:count-ore', true, 1]),
    ...new Array(3).fill(['woodcutting:count-log', true, 1]),
    ...new Array(4).fill(['fishing:count-fish', true, 1]),
  ]);
});

test('phren roots: the area chop sound each bark, and the captured last-bark line and sound', () => {
  bindPrep();
  const { player, run } = startedRun('Chopper', { random: seeded(22) });
  try {
    const roots = placeNode(run, 36066);
    const areaSounds = [];
    const Sounds = PluginManager.getCoreApi().Sounds;
    const original = Sounds.playAreaSound;
    Sounds.playAreaSound = (options) => areaSounds.push(options);
    try {
      player.sounds = [];
      Resources.gather(run, player, roots, noShards);
      ticks(7);
    } finally {
      Sounds.playAreaSound = original;
    }
    assert.equal(player.inventory.getAmount(23878), 3);
    const at = player.getLocation();
    assert.deepEqual(areaSounds.map((sound) => [sound.soundId, sound.x, sound.y, sound.radius]),
      new Array(3).fill([2735, at.getX(), at.getY(), 1]), 'sound_area 2735 on the chopper\'s tile, range 1');
    assert.deepEqual(player.sounds, [2734], 'synth 2734 as the last bark comes off');
    assert.equal(player.messages.at(-1), 'You chop the last of the salvageable bark from the roots.');
    assert.equal(nodeAt(run, roots)?.getId(), 36067);
  } finally {
    run.end('exit', { fade: false });
  }
});

test('a fishing spot: four fish, "You catch the last of the fish.", and a full inventory stops it in a message box', () => {
  bindPrep();
  const { player, run } = startedRun('Fisher', { random: seeded(23) });
  try {
    const spot = placeNode(run, 36068);
    Resources.gather(run, player, spot, noShards);
    ticks(10);
    assert.equal(player.inventory.getAmount(23872), 4);
    assert.equal(player.messages.at(-1), 'You catch the last of the fish.');
    assert.equal(nodeAt(run, spot)?.getId(), 36069);
    assert.equal(player.xp.Fishing ?? player.xp.FISHING ?? Object.values(player.xp)[0], 40, '10 XP a fish');
    // Room for one fish: it is caught, and the next tick the full inventory ends it (rsprox 3276).
    const second = placeNode(run, 36068, 9, 9);
    ticks(3); // the last fish's cycle runs out before the next spot
    while (player.inventory.getFreeSlots() > 1) player.inventory.adds(23872);
    player.statements.length = 0;
    player.sounds = [];
    Resources.gather(run, player, second, noShards);
    ticks(1);
    assert.equal(player.inventory.getFreeSlots(), 0, 'the last slot filled');
    assert.equal(player.statements.length, 0);
    ticks(1);
    assert.equal(player.statements.length, 1, '"You can\'t carry any more fish." in a message box');
    assert.deepEqual(player.sounds, [2277]);
    assert.equal(player.animations.at(-1), -1);
    assert.equal(nodeAt(run, second)?.getId(), 36068, 'the spot keeps its other fish');
  } finally {
    run.end('exit', { fade: false });
  }
});

test('linum: no last-fibre line, and a full inventory that already holds linum keeps picking (it stacks)', () => {
  bindPrep();
  const { player, run } = startedRun('Picker', { random: seeded(24) });
  try {
    const plant = placeNode(run, 36072);
    player.inventory.adds(23876);
    while (player.inventory.getFreeSlots() > 0) player.inventory.adds(23872);
    player.sounds = [];
    Resources.gather(run, player, plant, noShards);
    ticks(7);
    assert.equal(player.inventory.getAmount(23876), 4, 'three more onto the stack');
    assert.equal(player.messages.at(-1), 'You pick some fibre from the plant.', 'no message as it runs out (rsprox 3276)');
    assert.deepEqual(player.sounds, [2581, 2581, 2581]);
    assert.equal(nodeAt(run, plant)?.getId(), 36073);
    assert.equal(player.xp.Farming ?? player.xp.FARMING ?? Object.values(player.xp)[0], 3, '1 Farming XP a fibre');
  } finally {
    run.end('exit', { fade: false });
  }
});

test('re-clicking, or switching node, never yields sooner than the running 3-tick cycle', () => {
  bindPrep();
  const { player, run } = startedRun('Clicker', { random: seeded(26) });
  try {
    const deposit = placeNode(run, 36064);
    const other = placeNode(run, 36064, 9, 9);
    const ore = [];
    for (let tick = 1; tick <= 7; tick++) {
      Resources.gather(run, player, tick % 2 ? deposit : other, noShards);
      ticks(1);
      ore.push(player.inventory.getAmount(23877));
    }
    assert.deepEqual(ore, [1, 1, 1, 2, 2, 2, 3], 'one ore every 3 ticks however often it is clicked');
    // Stopped mid-cycle (moved away), the cycle keeps counting: a click 1 tick later waits for it.
    Resources.stopGathering(player);
    ticks(1);
    Resources.gather(run, player, other, noShards);
    ticks(1);
    assert.equal(player.inventory.getAmount(23877), 3, 'not on tick 9, a tick after the click');
    ticks(1);
    assert.equal(player.inventory.getAmount(23877), 4, 'due on tick 10, as without the stop');
  } finally {
    run.end('exit', { fade: false });
  }
});

test('a move the gathering task notices itself keeps the cycle on time', () => {
  bindPrep();
  const { player, run } = startedRun('Mover', { random: seeded(27) });
  try {
    const deposit = placeNode(run, 36064);
    const other = placeNode(run, 36064, 9, 9);
    const start = player.getLocation();
    Resources.gather(run, player, deposit, noShards);
    ticks(2); // ore on tick 1
    player.moveTo(start.transform(1, 0, 0));
    ticks(1); // tick 3: the task sees the move and stops
    Resources.gather(run, player, other, noShards);
    ticks(1);
    assert.equal(player.inventory.getAmount(23877), 2, 'the next ore on tick 4, as without the stop');
  } finally {
    run.end('exit', { fade: false });
  }
});

test('no shard find when a full inventory has nowhere to put them', () => {
  bindPrep();
  const { player, run } = startedRun('Crammed', { random: seeded(28) });
  try {
    const roots = placeNode(run, 36066);
    player.inventory.adds(23878);
    while (player.inventory.getFreeSlots() > 0) player.inventory.adds(23872);
    Resources.gather(run, player, roots, () => 0);
    ticks(1);
    assert.equal(player.inventory.getAmount(23878), 2, 'the bark stacks');
    assert.equal(player.inventory.getAmount(23866), 0);
    assert.ok(!player.messages.some((message) => /crystal shards/.test(message)));
  } finally {
    run.end('exit', { fade: false });
  }
});

test('a yield finds 10-30 shards one time in three (Wiki)', () => {
  assert.equal(Resources.SHARD_CHANCE, 3);
  assert.deepEqual(Resources.SHARDS, { min: 10, max: 30 });
  bindPrep();
  const { player, run } = startedRun('Lucky', { random: seeded(25) });
  try {
    const roots = placeNode(run, 36066);
    // 0 rolls the find; 0.999... the top amount.
    const rolls = [0, 0.9999];
    Resources.gather(run, player, roots, () => rolls.shift() ?? 0.99);
    ticks(1);
    assert.equal(player.inventory.getAmount(23866), 30);
    assert.ok(player.messages.includes('You find 30 crystal shards.'));
  } finally {
    run.end('exit', { fade: false });
  }
});

test('the singing bowl follows the Wiki costs and upgrades worn gear in place', () => {
  bindPrep();
  const { player, run } = startedRun('Singer', { random: seeded(31) });
  try {
    const items = Items.itemsFor('regular');
    // A basic set: 3 of each resource and 150 shards.
    player.inventory.adds(items.shards, 150);
    for (const id of [items.ore, items.bark, items.linum]) player.inventory.adds(id, 3);
    const bowl = run.map.getTemplateObjects(run.map.roomTile(run.map.room(run.map.start.x, run.map.start.y), 3, 12))[0];
    interact('Singing Bowl', 'Sing-crystal', player, bowl);
    const recipes = Items.bowlRecipes('regular', (id) => player.inventory.contains(id));
    for (const piece of ['helm', 'body', 'legs']) {
      assert.ok(recipes.some((recipe) => recipe.id === items[piece][0]), `${piece} (basic) offered`);
      player.menu.execute(items[piece][0], 1);
    }
    assert.equal(player.inventory.getAmount(items.shards), 0, 'a basic set is 150 shards');
    assert.equal(player.inventory.getAmount(items.ore), 0, 'and 3 ore');
    // Worn and upgraded where it is worn.
    const helmSlot = 0;
    player.inventory.delete(items.helm[0], 1);
    player.equipment.setItem(helmSlot, { getId: () => items.helm[0] });
    player.inventory.adds(items.shards, 50);
    for (const id of [items.ore, items.bark, items.linum]) player.inventory.adds(id, 1);
    interact('Singing Bowl', 'Sing-crystal', player, bowl);
    player.menu.execute(items.helm[1], 1);
    assert.equal(player.equipment.slots[helmSlot]?.id, items.helm[1], 'the worn helm is attuned in place');
    // Weapons: a frame, then 50 shards, then the component.
    player.inventory.adds(items.frame);
    interact('Singing Bowl', 'Sing-crystal', player, bowl);
    player.menu.execute(items.bow[0], 1);
    assert.ok(player.inventory.contains(items.bow[0]));
    assert.ok(!player.inventory.contains(items.frame));
    // Vials repeat for the amount chosen, 10 shards each.
    player.inventory.adds(items.shards, 25);
    interact('Singing Bowl', 'Sing-crystal', player, bowl);
    player.menu.execute(items.vial, 5);
    assert.equal(player.inventory.getAmount(items.vial), 2);
    assert.equal(player.inventory.getAmount(items.shards), 5);
  } finally {
    run.end('exit', { fade: false });
  }
});

const startBowl = (run) => run.map.getTemplateObjects(run.map.roomTile(run.map.room(run.map.start.x, run.map.start.y), 3, 12))[0];
const SING_LINE = 'With the help of the crystal bowl, you sing a beautiful song and shape the crystals.';

test('the singing bowl opens on a quantity of 1 and comes straight back after an item (issue 8878; rsprox 3276)', () => {
  bindPrep();
  const { player, run } = startedRun('Chorister', { random: seeded(33) });
  try {
    const items = Items.itemsFor('regular');
    const bowl = startBowl(run);
    player.inventory.resetItems();
    player.inventory.adds(items.shards, 30);
    interact('Singing Bowl', 'Sing-crystal', player, bowl);
    const first = player.menu;
    assert.equal(first.getOptions().lastAmount, 1, 'the quantity opens on 1, not on All');
    assert.equal(first.getOptions().mode, 22, "clientscript 2046's first argument at the bowl");
    assert.deepEqual(first.getItems(), [items.teleportCrystal, items.vial, items.helm[0], items.body[0], items.legs[0],
      items.halberd[0], items.staff[0], items.bow[0], items.comboFish, items.escapeCrystal], "live's order");
    player.sounds = []; player.typed = [];
    first.execute(items.vial, 1);
    assert.equal(player.inventory.getAmount(items.vial), 1);
    assert.notEqual(player.menu, first, 'the menu is open again without another click on the bowl');
    assert.equal(player.menu.getOptions().lastAmount, 1, 'and on 1 again');
    assert.deepEqual(player.sounds, [8], 'synth 8 as the bowl makes something');
    assert.deepEqual(player.typed, [[105, SING_LINE]], 'its line goes to the filterable channel');
    // Several in a row from the menu that came back, until nothing more can be paid for.
    player.menu.execute(items.vial, 1);
    const last = player.menu;
    last.execute(items.vial, 1);
    assert.equal(player.inventory.getAmount(items.vial), 3);
    assert.equal(player.inventory.getAmount(items.shards), 0);
    assert.equal(player.menu, last, 'with nothing left to make it does not come back (Wiki, 8 August 2019)');
  } finally {
    run.end('exit', { fade: false });
  }
});

test("the bowl's largest quantity: free slots or paddlefish held, and what the shards pay for at 10 each (rsprox 3285)", () => {
  bindPrep();
  const { player, run } = startedRun('Counter', { random: seeded(34) });
  try {
    const items = Items.itemsFor('regular');
    const bowl = startBowl(run);
    const most = (shards, paddlefish, filler) => {
      player.inventory.resetItems();
      if (shards) player.inventory.adds(items.shards, shards);
      if (paddlefish) player.inventory.adds(items.paddlefish, paddlefish);
      if (filler) player.inventory.adds(items.grymLeaf, filler);
      interact('Singing Bowl', 'Sing-crystal', player, bowl);
      return player.menu.getOptions().maxAmount;
    };
    assert.equal(most(101, 0, 12), 10, '15 slots free, 101 shards: the shards cap it');
    assert.equal(most(500, 0, 18), 9, '9 slots free');
    assert.equal(most(500, 21, 2), 21, '4 slots free and 21 paddlefish: the fish count');
    assert.equal(most(5, 0, 0), 1, 'never below 1');
    assert.equal(most(0, 0, 0), 1);
  } finally {
    run.end('exit', { fade: false });
  }
});

test('a bowl choice the player cannot pay for: the message box, then the menu again as it is continued (rsprox 3276)', () => {
  bindPrep();
  const { player, run } = startedRun('Pauper', { random: seeded(35) });
  const items = Items.itemsFor('regular');
  const bowl = startBowl(run);
  player.inventory.resetItems();
  interact('Singing Bowl', 'Sing-crystal', player, bowl);
  const menu = player.menu;
  player.statements.length = 0;
  menu.execute(items.helm[0], 1);
  assert.equal(player.menu, menu, 'no menu while the box is up');
  assert.equal(player.statements.length, 1);
  const box = player.statements[0].getDialogues();
  assert.equal(box.get(0).getText(), 'You do not have the materials required to make that.');
  box.get(1).send(player);
  assert.ok(player.menu && player.menu !== menu, 'continuing the box brings the menu back');
  assert.equal(player.menu.getOptions().lastAmount, 1, 'on 1 again');
  const back = player.menu;
  run.end('exit', { fade: false });
  box.get(1).send(player);
  assert.equal(player.menu, back, 'not once the run is over');
});

test('the bowl is out of reach once the timer drags the player to the Hunllef: its menu closes and a late choice makes nothing', () => {
  bindPrep();
  const items = Items.itemsFor('regular');
  // The menu that came back after an item, then the box of a choice the player could not pay for.
  for (const pending of ['menu', 'box']) {
    const { player, run } = startedRun(`Latecomer-${pending}`, { random: seeded(36) });
    try {
      player.inventory.resetItems();
      player.inventory.adds(items.shards, 30);
      interact('Singing Bowl', 'Sing-crystal', player, startBowl(run));
      player.menu.execute(items.vial, 1);
      const open = player.menu;
      player.statements.length = 0;
      if (pending === 'box') open.execute(items.helm[0], 1);
      const box = player.statements[0]?.getDialogues();
      run.prepLeft = 1;
      ticks(2);
      assert.equal(run.stage, 'boss');
      assert.ok(run.inArena(player.getLocation()), 'dragged into the boss room');
      assert.equal(player.menu, null, 'the open menu closes with the move');
      open.execute(items.vial, 1);
      box?.get(1).send(player);
      assert.equal(player.inventory.getAmount(items.vial), 1, 'nothing more is made');
      assert.equal(player.inventory.getAmount(items.shards), 20, 'and nothing more is paid');
      assert.equal(player.menu, null, 'nor does the menu come back');
    } finally {
      run.end('exit', { fade: false });
    }
  }
});

test('filling a vial: the tap sound and a filterable line with each (rsprox 3276 tick 10090)', () => {
  bindPrep();
  const { player, run } = startedRun('Filler', { random: seeded(36) });
  try {
    const items = Items.itemsFor('regular');
    player.inventory.resetItems();
    player.inventory.adds(items.vial, 2);
    player.sounds = []; player.typed = [];
    interact('Water Pump', 'Fill-from', player, null);
    ticks(4);
    assert.equal(player.inventory.getAmount(items.waterVial), 2);
    assert.deepEqual(player.sounds, [2609, 2609]);
    assert.deepEqual(player.typed, new Array(2).fill([105, 'You fill a crystal vial with water.']));
  } finally {
    run.end('exit', { fade: false });
  }
});

test("what lies on the maze's floor lasts 18,000 ticks, not the usual 300 (issue 8878; rsprox 3276, 3285)", () => {
  bindPrep();
  const { Item } = require('../dist/game/model/Item');
  const { ItemOnGroundManager } = require('../dist/game/entity/impl/grounditem/ItemOnGroundManager');
  const { player, run } = startedRun('Dropper', { random: seeded(37) });
  let dropped = null;
  try {
    assert.equal(player.getPrivateArea(), run.map, 'in the maze');
    assert.equal(run.map.groundItemDespawnDelay(), 18000);
    // A paddlefish dropped by the range, through the engine's own drop registration.
    dropped = ItemOnGroundManager.registerLocation(player, new Item(Items.itemsFor('regular').paddlefish, 1), player.getLocation().clone());
    assert.equal(dropped.getPrivateArea(), run.map);
    assert.equal(dropped.getDespawnDelay(), 18000);
    for (let tick = 0; tick < 3000; tick++) dropped.process();
    assert.equal(dropped.isPendingRemoval(), false, 'still there after half an hour');
  } finally {
    if (dropped) ItemOnGroundManager.deregister(dropped);
    run.end('exit', { fade: false });
  }
});

test('an Egniol potion: water-filled vial, grym leaf, 10 shards ground to dust', () => {
  bindPrep();
  const { player, run } = startedRun('Brewer', { random: seeded(41) });
  try {
    const items = Items.itemsFor('regular');
    player.inventory.adds(items.waterVial);
    player.inventory.adds(items.grymLeaf);
    player.inventory.adds(items.shards, 12);
    const use = (a, b, ids) => hooks.itemOnItem[`${a}|${b}`]({ player, usedItemId: ids[0], usedWithItemId: ids[1] });
    use('Grym leaf', 'Water-filled vial', [items.grymLeaf, items.waterVial]);
    assert.ok(player.inventory.contains(items.grymPotion));
    use('Pestle and mortar', 'Crystal shards', [items.pestle, items.shards]);
    assert.equal(player.inventory.getAmount(items.dust), 10);
    assert.equal(player.inventory.getAmount(items.shards), 2);
    use('Crystal dust', 'Grym potion (unf)', [items.dust, items.grymPotion]);
    assert.ok(player.inventory.contains(items.egniol3), 'an Egniol potion (3)');
    assert.equal(player.inventory.getAmount(items.dust), 0);
  } finally {
    run.end('exit', { fade: false });
  }
});

test('a spare component grinds into 80 shards after a confirmation, and the run names its Egniol vial', () => {
  bindPrep();
  const { player, run } = startedRun('Grinder', { random: seeded(47), corrupted: true });
  try {
    const items = Items.itemsFor('corrupted');
    player.inventory.adds(items.spike);
    hooks.itemOnItem['Pestle and mortar|Corrupted spike']({ player, usedItemId: items.pestle, usedWithItemId: items.spike });
    assert.ok(player.inventory.contains(items.spike), 'nothing before the confirmation');
    const yes = hooks.prompts.at(-1).args[1];
    yes();
    yes();
    assert.equal(player.inventory.getAmount(items.spike), 0);
    assert.equal(player.inventory.getAmount(items.shards), 80, 'a second confirmation grinds nothing');
    const dose = { player, name: 'Egniol potion' };
    hooks.custom['potions:dose'](dose);
    assert.equal(dose.emptyItemId, items.vial);
  } finally {
    run.end('exit', { fade: false });
  }
});

test('with a full inventory the bowl and the pestle take nothing they have no room to give back', () => {
  bindPrep();
  const { player, run } = startedRun('Packed', { random: seeded(43) });
  try {
    const items = Items.itemsFor('regular');
    player.inventory.adds(items.shards, 100);
    const filler = items.grymLeaf;
    while (player.inventory.getFreeSlots() > 0) player.inventory.adds(filler);
    const before = player.inventory.getAmount(items.shards);
    const bowl = run.map.getTemplateObjects(run.map.roomTile(run.map.room(run.map.start.x, run.map.start.y), 3, 12))[0];
    interact('Singing Bowl', 'Sing-crystal', player, bowl);
    player.menu.execute(items.vial, 5);
    assert.equal(player.inventory.getAmount(items.shards), before, 'no shards taken for a vial with nowhere to go');
    assert.equal(player.inventory.getAmount(items.vial), 0);
    const use = (a, b, ids) => hooks.itemOnItem[`${a}|${b}`]({ player, usedItemId: ids[0], usedWithItemId: ids[1] });
    use('Pestle and mortar', 'Crystal shards', [items.pestle, items.shards]);
    assert.equal(player.inventory.getAmount(items.shards), before, 'no shards ground into dust that cannot be held');
    assert.equal(player.inventory.getAmount(items.dust), 0);
    player.inventory.delete(filler, 1);
    use('Pestle and mortar', 'Crystal shards', [items.pestle, items.shards]);
    assert.equal(player.inventory.getAmount(items.dust), 10, 'with a slot free the dust is made');
  } finally {
    run.end('exit', { fade: false });
  }
});

test('the teleport crystal works only away from the start room and before the fight', () => {
  bindPrep();
  const { player, run } = startedRun('Teleporter', { random: seeded(51) });
  try {
    const slot = player.inventory.slots.findIndex((slot) => slot?.id === I.TELEPORT_CRYSTAL);
    const use = () => hooks.items['Teleport crystal'].Activate({ player, itemId: I.TELEPORT_CRYSTAL, slot });
    use();
    assert.ok(player.inventory.contains(I.TELEPORT_CRYSTAL), 'not used in the start room');
    const elsewhere = run.map.room(run.map.start.x === 3 ? 4 : 3, run.map.start.x === 3 ? 3 : 4);
    run.map.lightRoom(elsewhere.gridX, elsewhere.gridY);
    player.moveTo(run.map.roomTile(elsewhere, 7, 7));
    use();
    assert.ok(!player.inventory.contains(I.TELEPORT_CRYSTAL), 'used up');
    assert.ok(run.inStartRoom(player.getLocation()), 'back at the start');
  } finally {
    run.end('exit', { fade: false });
  }
});

// ------------------------------------------------------------------ monsters

const Monsters = require('../plugins/minigames/gauntlet/Monsters.Gauntlet');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { NpcDefinition } = require('../dist/game/definition/NpcDefinition');

test('every Gauntlet monster has its own animations, and the casters their projectiles', () => {
  new NpcDefinitionLoader().load();
  for (const monster of Object.values(Monsters.MONSTERS)) {
    for (const id of Object.values(monster.ids)) {
      const definition = NpcDefinition.forId(id);
      assert.notEqual(definition.getAttackAnim(), 422, `${id} attacks like a player`);
      assert.notEqual(definition.getDeathAnim(), 836, `${id} dies like a player`);
    }
  }
  assert.equal(NpcDefinition.forId(9033).getProjectileId(), 1701, 'the dragon breathes its own projectile');
  assert.equal(NpcDefinition.forId(9048).getProjectileId(), 1706, 'the corrupted dark beast fires its own (crystal_dark_beast_range_travel_hm, rsprox 3285 and 1158)');
  assert.deepEqual({ ...NpcDefinition.forId(9048).getProjectileArc() }, { startHeight: 19, endHeight: 23.5, angle: 8, progress: 128 });
});

test('lit rooms hold monsters or their demi-boss, and the maze takes them with it', () => {
  const api = bindHooks();
  Shared.bind(api);
  const { player, run } = startedRun('Hunter', { random: seeded(61) });
  let weak = 0;
  let strong = 0;
  for (const room of run.map.rooms.flat()) {
    if (room.special) continue;
    run.lightRoom(room.gridX, room.gridY);
    const npcs = run.map.getEntities?.() ?? run.map.entities.filter((entity) => entity.isNpc?.());
    const here = npcs.filter((npc) => run.map.roomAt(npc.getLocation()) === room);
    if (room.demiBoss) {
      assert.equal(here.length, 1, 'a demi-boss alone');
      assert.equal(here[0].getId(), Monsters.MONSTERS[room.demiBoss].ids.regular);
      continue;
    }
    for (const npc of here) {
      const tier = Monsters.byId.get(npc.getId()).tier;
      if (tier === 'weak') weak++;
      else strong++;
      const x = npc.getLocation().getX() - run.map.roomTile(room, 0, 0).getX();
      assert.ok(x >= 3 && x <= 12, 'on the inner floor');
    }
  }
  assert.ok(weak > 0 && strong > 0, `weak ${weak}, strong ${strong}`);
  const spawned = run.map.entities.filter((entity) => entity.isNpc?.());
  run.end('exit', { fade: false });
  ticks(1);
  assert.ok(spawned.every((npc) => npc.removed), 'the monsters go with the maze');
});

test("a demi-boss appears on its room's pad, clear of the vines (issue 8878; rsprox 3276, 3285, 1158)", () => {
  const api = bindHooks();
  Shared.bind(api);
  // Live's south-western tile by the room's template chunk Y and its turn: 27 spawns, 12 of the 16.
  const LIVE = {
    704: { 1: [4, 6], 2: [6, 8], 3: [8, 6] },
    706: { 1: [6, 6], 2: [6, 6], 3: [6, 6] },
    708: { 0: [7, 6], 2: [5, 6], 3: [6, 7] },
    710: { 1: [7, 6], 2: [6, 5], 3: [5, 6] },
  };
  const SIZES = { bear: 3, dragon: 4, dark_beast: 3 };
  const seen = new Set();
  let dragonBehindVines = 0;
  for (const corrupted of [false, true]) {
    for (let seed = 1; seed <= 16; seed++) {
      const { run } = startedRun(`Stalker${seed}${corrupted ? 'C' : ''}`, { corrupted, random: seeded(seed * 31) });
      try {
        const { map } = run;
        const blocked = (tile) => (RegionManager.getClipping(tile.getX(), tile.getY(), tile.getZ(), map) & RegionManager.BLOCKED_MASK) !== 0;
        for (const room of map.rooms.flat()) {
          if (!room.demiBoss) continue;
          run.lightRoom(room.gridX, room.gridY);
          const [npc] = map.entities.filter((entity) => entity.isNpc?.() && map.roomAt(entity.getLocation()) === room);
          const size = NpcDefinition.forId(npc.getId()).getSize();
          assert.equal(size, SIZES[room.demiBoss], `${room.demiBoss} is ${SIZES[room.demiBoss]} tiles wide`);
          const origin = map.roomTile(room, 0, 0);
          const at = [npc.getLocation().getX() - origin.getX(), npc.getLocation().getY() - origin.getY()];
          const where = `${room.demiBoss} in template ${room.template.chunkY} turned ${room.rotation}`;
          for (let x = 0; x < size; x++) {
            for (let y = 0; y < size; y++) assert.ok(!blocked(map.roomTile(room, at[0] + x, at[1] + y)), `${where} stands in scenery`);
          }
          // The pads are the edge templates' (a corner room, open to demi-bosses since 22 July 2026, has no recorded pad).
          const live = room.type === 'EDGE' ? LIVE[room.template.chunkY]?.[room.rotation] : null;
          if (live) assert.deepEqual(at, live, where);
          if (room.type === 'EDGE') seen.add(`${room.template.chunkY}/${room.rotation}`);
          // The reported room: vines run along x = 10, and the dragon stood in them at (7, 7).
          if (room.demiBoss === 'dragon' && room.template.chunkY === 710 && room.rotation === 3) {
            dragonBehindVines++;
            assert.ok(blocked(map.roomTile(room, 10, 8)), 'the vines');
            const shoots = (x, y) => RegionManager.canProjectileAttackBounds(map.roomTile(room, x, y), npc.getLocation(), 1, 1, size, size, map);
            assert.equal(shoots(11, 8), false, 'no shot through the vines from behind them');
            assert.equal(shoots(9, 8), true, 'a clear shot from its own side');
          }
        }
      } finally {
        run.end('exit', { fade: false });
      }
    }
  }
  assert.equal(seen.size, 16, 'every edge template at every turn');
  assert.ok(dragonBehindVines > 0, 'the reported room came up');
  // A room with no pad on record: the middle square (6, 6) when it is free, else the free square nearest it.
  // A 4x4 always fits there, so wider squares stand in for a room whose middle is taken.
  const far = (x, y) => Math.max(Math.abs(x - 6), Math.abs(y - 6));
  let middleTaken = 0;
  for (let seed = 1; seed <= 16; seed++) {
    const { run } = startedRun(`StalkerFallback${seed}`, { random: seeded(seed * 31) });
    try {
      const { map } = run;
      for (const room of map.rooms.flat()) {
        if (!room.demiBoss) continue;
        map.lightRoom(room.gridX, room.gridY); // the scenery alone: a node on its pad can take a square here
        for (const size of [4, 5, 6]) {
          const free = (x, y) => {
            for (let dx = 0; dx < size; dx++) {
              for (let dy = 0; dy < size; dy++) {
                const tile = map.roomTile(room, x + dx, y + dy);
                if (RegionManager.getClipping(tile.getX(), tile.getY(), tile.getZ(), map) & RegionManager.BLOCKED_MASK) return false;
              }
            }
            return true;
          };
          // Every square of that size clear of the room's walls and doorways (tiles 3 to 12).
          let nearest = Infinity;
          for (let x = 3; x + size - 1 <= 12; x++) {
            for (let y = 3; y + size - 1 <= 12; y++) if (free(x, y)) nearest = Math.min(nearest, far(x, y));
          }
          if (nearest === Infinity) continue;
          const spot = Monsters.demiSpot(map, { ...room, template: { ...room.template, chunkY: -1 } }, size);
          const where = `${size}x${size} in template ${room.template.chunkY} turned ${room.rotation}`;
          assert.ok(free(spot.x, spot.y), `a free square (${where})`);
          assert.equal(far(spot.x, spot.y), nearest, `the nearest one to the middle (${where})`);
          if (size === 4) assert.equal(nearest, 0, `a demi-boss fits the middle (${where})`);
          if (nearest > 0) middleTaken++;
        }
      }
    } finally {
      run.end('exit', { fade: false });
    }
  }
  assert.ok(middleTaken > 0, 'a room whose middle is taken came up');
});

test('drops follow the Wiki: a frame from the first weak kill, demi-bosses their missing component', () => {
  bindHooks();
  const { player, run } = startedRun('Looter', { random: seeded(71) });
  try {
    const items = Items.itemsFor('regular');
    const has = (drops, id) => drops.some((drop) => drop.itemId === id);
    const first = Monsters.rollDrops(run, player, 9026, seeded(1));
    assert.ok(has(first, items.frame), 'the first weak kill drops a frame');
    const shards = first.find((drop) => drop.itemId === items.shards).amount;
    assert.ok(shards >= 20 && shards <= 30);

    // The bear drops its spike first, then a missing component, never one owned or dropped.
    assert.ok(has(Monsters.rollDrops(run, player, 9032), items.spike));
    const second = Monsters.rollDrops(run, player, 9032);
    assert.ok(!has(second, items.spike) && (has(second, items.orb) || has(second, items.bowstring)));
    assert.ok(has(second, items.frame), 'demi-bosses always drop a frame');
    Monsters.rollDrops(run, player, 9032);
    assert.ok(!COMPONENTS().some((id) => has(Monsters.rollDrops(run, player, 9033), id)), 'all three dropped: none more');

    // The second strong kill brings a frame if the first did not.
    run.strongFrame = false;
    run.kills.strong = 1;
    assert.ok(has(Monsters.rollDrops(run, player, 9031, () => 0.99), items.frame));

    // The general table is replaced for the run's monsters.
    const drops = [{ itemId: 995, amount: 1 }];
    hooks.custom['npc-drops:roll']({ player, npc: { __gauntletRun: run }, npcId: 9029, drops });
    assert.ok(!has(drops, 995) && has(drops, items.shards));
  } finally {
    run.end('exit', { fade: false });
  }

  function COMPONENTS() {
    const items = Items.itemsFor('regular');
    return [items.spike, items.orb, items.bowstring];
  }
});

test('nothing attacks into the start room', () => {
  bindHooks();
  const { player, run } = startedRun('Safe', { random: seeded(81) });
  try {
    const event = { attacker: { __gauntletRun: run }, target: player, allow: null };
    hooks.canAttack(event);
    assert.equal(event.allow, false);
    player.moveTo(run.map.roomTile(run.map.room(3, 3), 7, 7));
    const outside = { attacker: { __gauntletRun: run }, target: player, allow: null };
    hooks.canAttack(outside);
    assert.equal(outside.allow, null);
  } finally {
    run.end('exit', { fade: false });
  }
});

// ------------------------------------------------------------------ the Hunllef

const Hunllef = require('../plugins/minigames/gauntlet/Hunllef.Gauntlet');
const Weapons = require('../plugins/minigames/gauntlet/Weapons.Gauntlet');
const Commands = require('../plugins/minigames/gauntlet/Commands.Gauntlet');
const { PrayerHandler } = require('../dist/game/content/PrayerHandler');
const { CombatType } = require('../dist/game/content/combat/CombatType');

function bossRun(name, options = {}) {
  bindHooks();
  const started = startedRun(name, { random: seeded(91), ...options });
  const { player, run } = started;
  run.startBossPhase({ forced: true });
  return { ...started, fight: run.hunllef };
}

/** A player hit of a style, as the NpcHitModify hook sees it. */
function playerHit(style, amount = 10, bypass = false) {
  const parts = [{ damage: amount, setDamage(value) { this.damage = value; }, getDamage() { return this.damage; } }];
  const type = { melee: CombatType.MELEE, ranged: CombatType.RANGED, magic: CombatType.MAGIC }[style];
  return { parts, getCombatType: () => type, getHits: () => parts, updateTotalDamage() {}, bypassesProtectionPrayer: () => bypass,
    getTotalDamage: () => parts.reduce((sum, part) => sum + part.damage, 0) };
}

test('the Hunllef waits in its room and fights once the boss phase starts', () => {
  const { player, run, fight } = bossRun('Challenger');
  try {
    assert.ok(fight?.npc, 'spawned with the maze');
    assert.ok(fight.npc.flags.has('combat:no-retaliate'));
    assert.equal(run.map.roomAt(fight.npc.getLocation()), run.map.room(3, 3));
    ticks(3);
    assert.ok(fight.attacks >= 1, 'it attacks');
  } finally {
    run.end('exit', { fade: false });
  }
});

test('it switches between Ranged and Magic every 4 attacks, starting with Ranged', () => {
  const { player, run, fight } = bossRun('Counter');
  try {
    const styles = [];
    for (let i = 0; i < 9; i++) {
      styles.push(fight.style);
      fight.attack(player);
    }
    assert.deepEqual(styles, ['ranged', 'ranged', 'ranged', 'ranged', 'magic', 'magic', 'magic', 'magic', 'ranged']);
    // The stomp does not count.
    player.moveTo(fight.npc.getLocation().transform(1, 1));
    const before = fight.attacks;
    fight.attack(player);
    assert.equal(fight.attacks, before, 'stomp');
    assert.ok(fight.npc.animations.includes(8420));
  } finally {
    run.end('exit', { fade: false });
  }
});

test('its max hit follows the armour tier and the protection prayer (Wiki)', () => {
  const { player, run, fight } = bossRun('Tank', { corrupted: false });
  try {
    const items = Items.itemsFor('regular');
    assert.equal(Hunllef.armourTier(player, 'regular'), 0);
    player.equipment.setItem(0, { getId: () => items.helm[2] });
    player.equipment.setItem(4, { getId: () => items.body[2] });
    player.equipment.setItem(7, { getId: () => items.legs[1] });
    assert.equal(Hunllef.armourTier(player, 'regular'), 2, 'tiers 3 + 3 + 2');
    player.equipment.setItem(4, { getId: () => items.body[0] });
    assert.equal(Hunllef.armourTier(player, 'regular'), 2, 'one of each tier counts as full attuned');
    player.equipment.setItem(4, { getId: () => items.body[2] });
    player.equipment.setItem(7, { getId: () => -1 });
    assert.equal(Hunllef.armourTier(player, 'regular'), 2, 'two perfected pieces count as full attuned');
    player.equipment.setItem(7, { getId: () => items.legs[1] });
    assert.equal(Hunllef.MAX_HIT.regular.prayed[3], 6);
    assert.deepEqual(Hunllef.MAX_HIT.corrupted.unprayed, [68, 55, 45, 35]);
    // Praying correctly against ranged with attuned gear: never above 8.
    player.prayers[PrayerHandler.PROTECT_FROM_MISSILES] = true;
    fight.stop(); // only this attack
    fight.random = () => 0.999;
    fight.style = 'ranged';
    player.damage.length = 0;
    fight.standardAttack(player);
    ticks(10);
    assert.deepEqual(player.damage, [8]);
  } finally {
    run.end('exit', { fade: false });
  }
});

test("its shot reads the protection prayer up as the attack's tick ends, not as it lands (rsprox 3276, 3285)", () => {
  const { player, run, fight } = bossRun('Flicker', { corrupted: false });
  const missiles = PrayerHandler.PROTECT_FROM_MISSILES;
  try {
    fight.stop(); // only these attacks
    fight.random = () => 0.999;
    fight.style = 'ranged';
    const shot = (clicks) => {
      player.damage.length = 0;
      fight.standardAttack(player);
      clicks();
      return player.damage;
    };
    // Up the tick after it fired, though before it lands: live did full damage (5 of 7 shots, the others 0 and 1).
    assert.deepEqual(shot(() => { ticks(1); player.prayers[missiles] = true; ticks(10); }), [Hunllef.MAX_HIT.regular.unprayed[0]],
      'a prayer up the tick after does not protect');
    // Up on its own tick: the players' turns come after the fight's, so the click is taken after the attack. Live: 7 of 7 protected.
    player.prayers[missiles] = false;
    assert.deepEqual(shot(() => { player.prayers[missiles] = true; ticks(10); }), [Hunllef.MAX_HIT.regular.prayed[0]],
      "a prayer up on the attack's own tick protects");
    // Up as its tick ended, down before it lands: still protected.
    assert.deepEqual(shot(() => { ticks(1); player.prayers[missiles] = false; ticks(10); }), [Hunllef.MAX_HIT.regular.prayed[0]],
      'a prayer dropped after its tick still protects');
  } finally {
    run.end('exit', { fade: false });
  }
});

test('hits it protects against do nothing; the 6th off-prayer hit changes its prayer', () => {
  const { run, fight } = bossRun('Switcher');
  try {
    fight.protecting = 'magic';
    const blocked = playerHit('magic');
    fight.onHit(blocked);
    assert.equal(blocked.parts[0].damage, 0);
    for (let i = 0; i < 5; i++) fight.onHit(playerHit(i % 2 ? 'melee' : 'ranged'));
    assert.equal(fight.protecting, 'magic', 'five is not enough');
    const sixth = playerHit('ranged', 0);
    fight.onHit(sixth);
    assert.equal(fight.protecting, 'ranged', 'the sixth (even a zero) decides');
    assert.equal(fight.npc.transform, 9022, 'it takes its protect-from-ranged form');
    assert.equal(fight.npc.headIcon, Hunllef.HEAD_ICON.ranged, 'and shows Protect from Missiles overhead');
  } finally {
    run.end('exit', { fade: false });
  }
});

test('a hit that bypasses protection prayers goes through its prayer (issue 5037)', () => {
  const { run, fight } = bossRun('Piercer');
  try {
    fight.protecting = 'ranged';
    const pierced = playerHit('ranged', 12, true);
    fight.onHit(pierced);
    assert.equal(pierced.parts[0].damage, 12, 'prayer penetration keeps the damage');
    assert.equal(fight.wrongStyleHits, 1, 'it is still a hit on its prayer');
    for (let i = 0; i < 6; i++) fight.onHit(playerHit('ranged', 5, true));
    assert.equal(fight.protecting, 'ranged', 'hits on its prayer never switch it');
  } finally {
    run.end('exit', { fade: false });
  }
});

/** Area sounds played while `action` runs. */
function areaSoundsDuring(action) {
  const Sounds = PluginManager.getCoreApi().Sounds, original = Sounds.playAreaSound, played = [];
  Sounds.playAreaSound = (options) => played.push(options);
  try { action(); } finally { Sounds.playAreaSound = original; }
  return played;
}

/** A boss fight with the player three tiles south of the Hunllef and its hitpoints full. */
function duel(name, options = {}) {
  const started = bossRun(name, options);
  const { player, fight } = started;
  fight.npc.hitpoints = Hunllef.HITPOINTS[fight.mode];
  player.moveTo(fight.npc.getLocation().transform(2, -3));
  return started;
}

test('the fight opens 3 ticks after the barrier, with an attack every 5 ticks (rsprox 3276, 3285)', () => {
  const { player, run, fight } = duel('Opener');
  try {
    fight.nextSummon = Infinity;
    const attackTicks = [];
    const attack = fight.attack.bind(fight);
    fight.attack = (target) => { attackTicks.push(fight.ticks); attack(target); };
    ticks(13);
    assert.deepEqual(attackTicks, [3, 8, 13]);
    assert.equal(player.damage.length >= 1, true, 'its shots land');
  } finally {
    run.end('exit', { fade: false });
  }
});

test('its shots: projectile, sounds, impact and the hit as the shot lands (rsprox 3276, 3285)', (t) => {
  // The projectiles as they are sent: [spotanim, start and end in client cycles], and the last one whole.
  const shots = [];
  let sent = null;
  t.mock.method(PluginManager.getCoreApi().Projectile.prototype, 'sendProjectile', function () {
    sent = this;
    shots.push([this.projectileId, this.delay, this.speed]);
  });
  for (const corrupted of [false, true]) {
    const { player, run, fight } = duel(corrupted ? 'TargetC' : 'Target', { corrupted });
    try {
      fight.stop(); // only these attacks
      fight.nextSummon = Infinity;
      fight.turnOffPrayers = (target) => target.prayers.fill(false);
      const ids = Hunllef.SPOTANIM[fight.mode];
      assert.deepEqual(ids, corrupted
        ? { ranged: 1712, magic: 1708, magicImpact: 1710, disable: 1714, disableImpact: 1716, tornadoHit: 1718 }
        : { ranged: 1711, magic: 1707, magicImpact: 1709, disable: 1713, disableImpact: 1715, tornadoHit: 1717 });
      // Three tiles from its nearest tile: the shot lands 49 + 3 x 5 client cycles on, two ticks.
      const shot = (style, disableAt) => {
        Object.assign(fight, { style, disableAt, attacks: 0 });
        shots.length = 0; player.effects = []; player.graphics.length = 0; player.damage.length = 0; player.messages.length = 0;
        fight.standardAttack(player);
        assert.equal(fight.npc.animations.at(-1), 8419);
        ticks(1);
        assert.equal(player.damage.length, 0, 'not before the shot lands');
        ticks(1);
        assert.equal(player.damage.length, 1, 'the hit lands with the shot');
        return { shots: [...shots], effects: player.effects, impact: player.graphics.map((g) => [g.getId(), g.getDelay(), g.getHeight()]) };
      };
      assert.deepEqual(shot('ranged', -1), { shots: [[ids.ranged, 19, 64]], effects: [[4161, 2], [1965, 6]], impact: [] });
      // From the middle of its south side to the player, at live's heights and curve.
      assert.ok(sent.start.equals(fight.npc.getLocation().transform(2, 0)), 'it leaves from its tile nearest the player');
      assert.ok(sent.end.equals(player.getLocation()));
      assert.deepEqual([sent.startHeight, sent.endHeight, sent.angle, sent.progress], [53.5, 31, 18, 0]);
      assert.deepEqual(shot('magic', -1), { shots: [[ids.magic, 19, 64]], effects: [[4154, 2], [222, 6], [223, 64]], impact: [[ids.magicImpact, 64, 124]] });
      assert.ok(!player.messages.some((line) => /disabled/.test(line)));
      // The prayer-disabling attack: its own sounds (issue 8878), and the prayers go as it lands.
      player.prayers[PrayerHandler.PROTECT_FROM_MAGIC] = true;
      assert.deepEqual(shot('magic', 0), { shots: [[ids.disable, 19, 64]], effects: [[4154, 2], [134, 6], [135, 64]], impact: [[ids.disableImpact, 64, 124]] });
      assert.equal(player.prayers[PrayerHandler.PROTECT_FROM_MAGIC], false);
      assert.deepEqual(player.messages, ['<col=ef1020>Your prayers have been disabled!</col>']);
    } finally {
      run.end('exit', { fade: false });
    }
  }
});

test('a style change is heard: the growl 3 ticks after the third attack, the transition 2 after the fourth (issue 8878)', () => {
  const { player, run, fight } = duel('Listener');
  try {
    fight.nextSummon = Infinity;
    const heard = {}, animated = {};
    for (let tick = 1; tick <= 41; tick++) {
      player.effects = [];
      const before = fight.npc.animations.length;
      ticks(1);
      heard[tick] = player.effects;
      animated[tick] = fight.npc.animations.slice(before);
    }
    // Ranged attacks on ticks 3, 8, 13 and 18; Magic ones on 23, 28, 33 and 38.
    assert.deepEqual(heard[16], [[6997, 0]], 'the growl before it turns to Magic');
    assert.deepEqual(heard[20], [[6994, 0], [6994, 0]], 'the transition sound, sent twice');
    assert.deepEqual(animated[20], [8754], 'and its turn to Magic');
    assert.equal(fight.style, 'ranged', 'back on Ranged after the eighth');
    assert.deepEqual(heard[36], [[6996, 0]], 'the growl before it turns to Ranged');
    assert.deepEqual(heard[40], [[6994, 0], [6994, 0]]);
    assert.deepEqual(animated[40], [8755]);
    for (const tick of [14, 15, 17, 19, 21, 22]) assert.deepEqual(heard[tick], [], `nothing on tick ${tick}`);
  } finally {
    run.end('exit', { fade: false });
  }
});

test('a Magic run holds at most one prayer-disabling attack, four runs in five, at any of its four attacks (rsprox 3276, 3285, 1158)', () => {
  const { player, run, fight } = duel('Faithful');
  try {
    fight.stop();
    fight.nextSummon = Infinity;
    const fired = [];
    fight.shoot = (target, id) => fired.push(id);
    const magicRun = (roll) => {
      Object.assign(fight, { style: 'ranged', attacks: 3, random: () => roll });
      fight.attack(player); // the Ranged run's last attack decides the Magic run to come
      fired.length = 0;
      for (let i = 0; i < 4; i++) fight.attack(player);
      return fired.map((id) => (id === 1713 ? 'disable' : id === 1707 ? 'magic' : id));
    };
    assert.equal(Hunllef.DISABLE_RUN_CHANCE, 0.8);
    assert.deepEqual(magicRun(0), ['disable', 'magic', 'magic', 'magic']);
    assert.deepEqual(magicRun(0.5), ['magic', 'magic', 'disable', 'magic']);
    assert.deepEqual(magicRun(0.79), ['magic', 'magic', 'magic', 'disable']);
    assert.deepEqual(magicRun(0.8), ['magic', 'magic', 'magic', 'magic'], 'one run in five has none');
  } finally {
    run.end('exit', { fade: false });
  }
});

test('the summon: first at its 6th to 11th attack, then 9 to 14 on, never a style\'s last attack (rsprox 3276, 3285, 1158)', () => {
  const firsts = new Set();
  for (let seed = 1; seed <= 12; seed++) {
    const { player, run, fight } = duel(`Caller${seed}`, { random: seeded(seed * 977) });
    try {
      fight.stop();
      fight.shoot = () => {};
      const summons = [];
      fight.summonTornadoes = () => summons.push(fight.attacks + 1);
      for (let i = 0; i < 80; i++) fight.attack(player);
      assert.ok(summons.length >= 5);
      firsts.add(summons[0]);
      // An 8th-attack summon waits for the 9th, as any due on a style's 4th attack does.
      assert.ok([6, 7, 9, 10, 11].includes(summons[0]), `first at ${summons[0]}`);
      assert.ok(summons.every((attack) => attack % 4 !== 0), `never a 4th: ${summons}`);
      for (let i = 1; i < summons.length; i++) {
        const gap = summons[i] - summons[i - 1];
        assert.ok(gap >= 9 && gap <= 15, `gap ${gap}`);
      }
      assert.equal(fight.attacks, 80, 'the summon is one of the four attacks before a switch');
    } finally {
      run.end('exit', { fade: false });
    }
  }
  assert.ok(firsts.size >= 3, `the first varies: ${[...firsts]}`);
});

test('tornadoes: 1 / 2 / 3 (corrupted 2 / 3 / 4) by its hitpoints, 3 ticks after the summon, for 20 ticks', () => {
  for (const corrupted of [false, true]) {
    const { player, run, fight } = duel(corrupted ? 'StormC' : 'Storm', { corrupted });
    try {
      const max = Hunllef.HITPOINTS[fight.mode];
      const counts = [];
      for (const hp of [max, Math.floor(max / 2), Math.floor(max / 4)]) {
        fight.npc.hitpoints = hp;
        fight.stop();
        player.effects = [];
        fight.summonTornadoes(player);
        assert.equal(fight.npc.animations.at(-1), 8418);
        assert.deepEqual(player.effects, [[4180, 0], [3752, 60], [975, 65]]);
        ticks(2);
        assert.equal(fight.tornadoes.length, 0, 'not for 3 ticks');
        ticks(1);
        counts.push(fight.tornadoes.length);
      }
      assert.deepEqual(counts, corrupted ? [2, 3, 4] : [1, 2, 3]);
      assert.ok(fight.tornadoes.every((tornado) => tornado.npc.getId() === (corrupted ? 9039 : 9025)));
      // One catches the player: the hit, its graphic on them and the area sound on their tile.
      player.moveTo(fight.tornadoes[0].npc.getLocation());
      player.damage.length = 0; player.graphics.length = 0;
      const played = areaSoundsDuring(() => fight.tickTornadoes(player));
      assert.ok(player.damage.length >= 1);
      assert.equal(player.graphics[0].getId(), corrupted ? 1718 : 1717);
      const here = player.getLocation();
      assert.deepEqual(played.map((sound) => [sound.soundId, sound.x, sound.y, sound.radius]), new Array(player.damage.length).fill([4114, here.getX(), here.getY(), 16]));
      for (let i = 0; i < 20; i++) fight.tickTornadoes(player);
      assert.equal(fight.tornadoes.length, 0, 'gone after 20 ticks');
      // A summon as the player dies: the fight is over, so none appear beside them.
      fight.summonTornadoes(player);
      player.hp = 0;
      ticks(3);
      assert.equal(fight.tornadoes.length, 0, 'none once the player is dead');
      player.hp = 99;
    } finally {
      run.end('exit', { fade: false });
    }
  }
});

test('a tornado moves a tile a tick by in-view teleports, and holds its tile the tick it hits (rsprox 3276, 3285)', () => {
  const { player, run, fight } = duel('Chased', { corrupted: true });
  try {
    fight.stop();
    fight.summonTornadoes(player);
    ticks(3);
    const [tornado] = fight.tornadoes;
    const { npc } = tornado;
    for (const other of fight.tornadoes.slice(1)) other.left = -1; // just the one
    // 03285 tick 3256: added at (1970, 5688) with the player 3 east and 3 north; diagonal steps, one a tick.
    npc.location = player.getLocation().transform(-3, -3);
    fight.tickTornadoes(player);
    fight.tickTornadoes(player);
    assert.deepEqual(npc.teleports.map((tile) => [tile.getX() - player.getLocation().getX(), tile.getY() - player.getLocation().getY()]), [[-2, -2], [-1, -1]]);
    // 03285 ticks 3270-3272: it ended a tick on the player's tile, hurt them and stayed though they stepped off; then it chased again.
    npc.location = player.getLocation();
    player.damage.length = 0;
    const was = npc.location;
    fight.tickTornadoes(player);
    player.moveTo(player.getLocation().transform(0, -2));
    assert.equal(player.damage.length, 1, 'it hurts them');
    assert.equal(npc.location, was, 'and holds its tile that tick');
    fight.tickTornadoes(player);
    assert.deepEqual([npc.location.getX() - was.getX(), npc.location.getY() - was.getY()], [0, -1], 'then chases again');
  } finally {
    run.end('exit', { fade: false });
  }
});

test('the stomp: its line and sounds at once, the damage 2 ticks on (rsprox 3276)', () => {
  const { player, run, fight } = duel('Underfoot');
  try {
    fight.stop();
    player.moveTo(fight.npc.getLocation().transform(1, 1));
    player.effects = []; player.damage.length = 0; player.messages.length = 0;
    fight.attack(player);
    assert.equal(fight.npc.animations.at(-1), 8420);
    assert.deepEqual(player.effects, [[4180, 0], [3752, 60]]);
    assert.deepEqual(player.messages, ["You're trampled beneath the Hunllef."]);
    ticks(1);
    assert.equal(player.damage.length, 0);
    ticks(1);
    assert.equal(player.damage.length, 1);
  } finally {
    run.end('exit', { fade: false });
  }
});

// rsprox 3276: 4,456 tile changes, each a loc_add_change with no loc_del. The client can show that without a rebuild.
test('a floor tile changes colour in one send, with no removal', (t) => {
  const { World } = require('../dist/game/World');
  const { player, run, fight } = duel('Painter');
  try {
    fight.stop();
    const sent = [], sender = player.getPacketSender();
    sender.sendObject = (object) => { sent.push(['add', object.getId()]); return sender; };
    sender.sendObjectRemoval = (object) => { sent.push(['remove', object.getId()]); return sender; };
    t.mock.method(player, 'getPacketSender', () => sender);
    t.mock.method(World, 'forEachNetworkPlayer', (send) => send(player));
    for (const look of [1, 2, 0]) fight.setFloor(5, 5, look);
    assert.deepEqual(sent, [['add', 36150], ['add', 36151], ['add', 36149]]);
  } finally {
    t.mock.restoreAll();
    run.end('exit', { fade: false });
  }
});

test('the floor: blue for 8 / 6 / 4 ticks (corrupted 7 / 5 / 3), the first a tick more, orange for twice that, then the next at once', () => {
  for (const corrupted of [false, true]) {
    const { player, run, fight } = duel(corrupted ? 'DancerC' : 'Dancer', { corrupted });
    try {
      fight.stop();
      const max = Hunllef.HITPOINTS[fight.mode];
      const warn = Hunllef.WARN_TICKS[fight.mode];
      assert.deepEqual(warn, corrupted ? [7, 5, 3] : [8, 6, 4]);
      const plain = Hunllef.IDS[fight.mode].floor;
      const look = (tile) => run.map.getObjects().find((o) => o.getType() === 22 && o.getLocation().equals(fight.arenaTile(tile.x, tile.y)))?.getId();
      const step = () => { fight.ticks++; fight.tickFloor(player); };
      /** Steps a pattern through: [ticks it was blue, ticks it was orange]. */
      const cycle = () => {
        const pattern = fight.pattern, tile = [...fight.floor.values()][0];
        let blue = 0, orange = 0;
        assert.equal(look(tile), plain + 1, 'blue');
        while (pattern.state === 'blue') { step(); blue++; }
        assert.equal(look(tile), plain + 2, 'orange');
        while (fight.pattern === pattern) { step(); orange++; }
        assert.notEqual(look(tile), plain + 2, 'no longer orange');
        return [blue, orange];
      };
      player.moveTo(run.map.roomTile(run.map.room(3, 3), 0, 0)); // off the arena
      fight.ticks = 100;
      fight.nextPattern = 107;
      const room = run.map.roomTile(run.map.room(3, 3), 8, 8);
      const played = areaSoundsDuring(() => {
        for (let i = 0; i < 6; i++) step();
        assert.equal(fight.pattern, null, 'the floor starts 7 ticks into the fight');
        step();
        assert.deepEqual(cycle(), [warn[0] + 1, warn[0] * 2], 'the first pattern');
      });
      assert.deepEqual(played.map((sound) => [sound.soundId, sound.x, sound.y, sound.radius]),
        new Array(3).fill([1315, room.getX(), room.getY(), 16]), 'the floor sound as a pattern starts, as it turns orange, and as the next starts');
      assert.equal(fight.pattern.state, 'blue', 'the next pattern is already down');
      assert.deepEqual(cycle(), [warn[0], warn[0] * 2], 'later ones have no extra tick');
      fight.npc.hitpoints = Math.floor(max / 2);
      assert.deepEqual(cycle(), [warn[1], warn[1] * 2]);
      fight.npc.hitpoints = Math.floor(max / 4);
      assert.deepEqual(cycle(), [warn[2], warn[2] * 2]);
      // It speeds up part-way: a pattern laid above two thirds turns as soon as the faster time is up.
      fight.npc.hitpoints = max;
      const slow = fight.pattern;
      for (let i = 0; i < warn[2]; i++) step();
      assert.equal(slow.state, 'blue');
      fight.npc.hitpoints = Math.floor(max / 4);
      step();
      assert.equal(slow.state, 'orange');
      // Orange tiles hurt 10-20 a tick; blue ones do not.
      while (fight.pattern === slow || fight.pattern.state !== 'blue') step();
      const tile = [...fight.floor.values()][0];
      player.moveTo(fight.arenaTile(tile.x, tile.y));
      player.damage.length = 0;
      step();
      assert.equal(player.damage.length, 0, 'blue is a warning');
      while (fight.pattern.state === 'blue') step();
      assert.equal(player.damage.length, 0, 'nor does the tick it turns orange');
      step();
      assert.equal(player.damage.length, 1, 'it hurts a player who ended the last tick on it');
      assert.ok(player.damage[0] >= 10 && player.damage[0] <= 20, 'orange tiles hurt 10-20');
      fight.stop();
      assert.equal(fight.pattern, null);
    } finally {
      run.end('exit', { fade: false });
    }
  }
});

test("the floor patterns are live's sets: squares, bands and rings by its hitpoints (rsprox 3276, 3285)", () => {
  const sizes = Hunllef.PATTERNS.map((set) => set.map((tiles) => tiles.length));
  assert.deepEqual(sizes, [
    new Array(8).fill(36),
    [36, 36, 36, 36, 48, 48, 48, 48, 72, 72],
    [64, 64, 52, 80, 36],
  ]);
  for (const tiles of Hunllef.PATTERNS.flat()) {
    assert.ok(tiles.every(([x, y]) => x >= 0 && y >= 0 && x < 12 && y < 12), 'inside the 12x12 arena');
    assert.equal(new Set(tiles.map(([x, y]) => `${x},${y}`)).size, tiles.length, 'no tile twice');
  }
});

test("the Hunllef's death sound (4167) is its definition's, with its hit sound", () => {
  new NpcDefinitionLoader().load();
  for (const id of [9021, 9022, 9023, 9035, 9036, 9037]) assert.equal(NpcDefinition.forId(id).getDeathSound(), 4167, String(id));
});

test('the Hunllef\'s death: its death form, the times a tick later, the lobby and the reward line 3 ticks on (rsprox 3285)', () => {
  for (const corrupted of [false, true]) {
    const { player, fight } = bossRun(corrupted ? 'Requiem' : 'Elegy', { corrupted });
    fight.npc.hitpoints = 0;
    const event = { npc: fight.npc, npcId: fight.npc.getId(), killer: player, remains: null };
    const api = Shared.api();
    const emit = api.emitCustomEvent;
    api.emitCustomEvent = (name, payload) => {
      if (name === 'gauntlet:end') player.messages.push('<gauntlet:end>');
      return emit?.call(api, name, payload);
    };
    try {
      const before = player.messages.length;
      hooks.npcDeathHandler(event);
      assert.equal(fight.npc.transform, corrupted ? 9038 : 9024, 'crystal_hunllef_death');
      assert.equal(fight.npc.animations.at(-1), 8422, 'hunllef_death_part_b');
      assert.equal(fight.npc.headIcon, -1, 'no prayer overhead');
      assert.deepEqual(event.remains, { ticks: 3 }, 'it stays 3 ticks more');
      assert.equal(player.messages.length, before, 'nothing is said yet');
      ticks(1);
      const said = player.messages.slice(before);
      assert.ok(said[0].startsWith(corrupted ? 'Corrupted challenge duration:' : 'Challenge duration:'), said[0]);
      assert.ok(said[1].startsWith('Preparation time:'), said[1]);
      assert.ok(said[2].includes('completion count is'), said[2]);
      assert.equal(said[3], '<gauntlet:end>', 'what the kill completes is told after the times');
      assert.ok(!said.includes('Your reward awaits you in the nearby chest.'), 'the reward line waits for the lobby');
      ticks(2);
      assert.notEqual(player.getLocation().getX(), 3032, 'still in the Hunllef\'s room');
      ticks(1);
      assert.equal(player.getLocation().getX(), 3032, 'the lobby 3 ticks after the times');
      assert.equal(player.messages.at(-1), 'Your reward awaits you in the nearby chest.');
    } finally {
      api.emitCustomEvent = emit;
    }
  }
  // Its death delay ends 3 ticks after its death animation starts, whichever prayer it shows.
  new NpcDefinitionLoader().load();
  for (const id of [9021, 9022, 9023, 9035, 9036, 9037]) assert.equal(NpcDefinition.forId(id).getDeathTicks(), 3, String(id));
});

test("the Hunllef's death through the engine's death task: its animation and sound on the killing hit's own tick though it was mid-step, the same for every prayer form (rsprox 3285 ticks 2348-2355, 3413-3420)", (t) => {
  new NpcDefinitionLoader().load();
  const { NPC } = require('../dist/game/entity/impl/npc/NPC');
  const { World } = require('../dist/game/World');
  const { NPCDeathTask } = require('../dist/game/task/impl/NPCDeathTask');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const core = PluginManager.getCoreApi();
  const heard = [];
  t.mock.method(core.Sounds, 'sendSound', (listener, sound) => heard.push(sound.getId?.() ?? sound.id));
  const removals = World.getRemoveNPCQueue();
  const queued = removals.length;
  t.after(() => removals.splice(queued));
  for (const id of [9021, 9022, 9023, 9035, 9036, 9037]) {
    const corrupted = id >= 9035;
    const { player, fight } = bossRun(`Coda${id}`, { corrupted });
    // The plugin's hooks as the engine calls them, and the engine's own NPC in the stand-in's place.
    t.mock.method(PluginManager, 'emitNpcBeforeDeath', (event) => { hooks.npcBeforeDeath(event); return event.preventDeath === true; });
    t.mock.method(PluginManager, 'emitNpcDeath', (event) => hooks.npcDeathHandler(event));
    const npc = new NPC(id, fight.npc.getLocation());
    npc.setRegistered(true);
    npc.__gauntletHunllef = fight;
    fight.npc = npc;
    const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    const killer = new Player(new PlayerSession(channel));
    killer.setIndex(9810);
    killer.setUsername('codakiller');
    killer.setRegistered(true);
    killer.setAttribute('bot-skip-persistence', true);
    killer.setLocation(npc.getLocation().transform(2, -3));
    try {
      npc.getCombat().addDamage(killer, 8);
      // It took a step on the killing tick: another NPC's death would wait 3 ticks for it to stand still.
      t.mock.method(npc.getMovementQueue(), 'getLastMoveCycle', () => World.getProcessCycle());
      assert.equal(NPCDeathTask.ticksUntilAnimation(npc), 3);
      heard.length = 0;
      npc.setHitpoints(0);
      npc.appendDeath();
      const on = {};
      const first = (key, tick, seen) => { if (seen && on[key] === undefined) on[key] = tick; };
      const look = (tick) => {
        first('animation', tick, npc.getAnimation()?.getId() === 8421);
        first('sound', tick, heard.includes(4167));
        first('form', tick, npc.getNpcTransformationId() === (corrupted ? 9038 : 9024) && npc.getAnimation()?.getId() === 8422);
        first('times', tick, player.messages.some((line) => line.includes('hallenge duration:')));
        first('gone', tick, removals.includes(npc));
        first('lobby', tick, player.getLocation().getX() === 3032);
      };
      // Tick 0 is the killing hit's own: live shows the hit, the animation and both sounds together (3285 tick 2348).
      look(0);
      for (let tick = 1; tick <= 8; tick++) {
        TaskManager.process();
        look(tick);
      }
      assert.deepEqual(on, { animation: 0, sound: 0, form: 3, times: 4, gone: 6, lobby: 7 }, `npc ${id}`);
      assert.equal(heard.filter((sound) => sound === 4167).length, 1, 'its death sound once');
    } finally {
      World.unregisterNpcPosition(npc);
      npc.setRegistered(false);
      killer.setRegistered(false);
      TaskManager.cancelTasks(killer);
    }
  }
});

test('killing the Hunllef completes the run', () => {
  const { player, run, fight } = bossRun('Victor');
  const completed = Run.statsOf(player).completions.regular;
  fight.npc.hitpoints = 0;
  hooks.npcDeathHandler({ npc: fight.npc, npcId: fight.npc.getId(), killer: player });
  ticks(6);
  assert.equal(Run.runOf(player), null, 'the run is over');
  assert.equal(Run.statsOf(player).completions.regular, completed + 1);
  assert.equal(player.getLocation().getX(), 3032, 'back in the lobby');
  assert.equal(player.varbits.get('varp2353'), 1, 'Enter-corrupted is now offered');
});

test('the Gauntlet weapons: staff max hits by tier, the bows need no arrows', () => {
  assert.deepEqual([23898, 23899, 23900].map((id) => Weapons.STAFF_MAX_HITS.get(id)), [23, 31, 39]);
  assert.deepEqual([23852, 23853, 23854].map((id) => Weapons.STAFF_MAX_HITS.get(id)), [23, 31, 39]);
  const { RangedWeapon, Ammunition } = require('../dist/game/content/combat/ranged/RangedData');
  for (const id of [23901, 23902, 23903, 23855, 23856, 23857]) {
    assert.equal(RangedWeapon.getSelfAmmo(id), Ammunition.GAUNTLET_BOW, `${id} fires without arrows`);
  }
});

/** A monster (or with `player`, a caster) standing at (x, y) on the Gauntlet's floor, `size` tiles wide. */
function standing(x, y, size = 1, player = false) {
  const location = new Location(x, y, 1);
  return { getLocation: () => location, getSize: () => size, isPlayer: () => player, isNpc: () => !player, getPrivateArea: () => null };
}

test("the Gauntlet staff's shot is live's: 51 cycles out, 46 + 10 a tile to the nearest tile, the splat as it lands (rsprox 3276, 3285, 1158)", () => {
  const from = standing(1979, 5692, 1, true);
  // 03285 tick 3225: from (1979, 5692) at the Hunllef on (1977, 5684), 4 tiles to its nearest: cycle 86, the splat 3 ticks on,
  // so queued 2 out: a hit on an NPC shows a tick after its delay, on the NPC's turn (CombatFactory.hitProcessingDelay).
  assert.equal(Weapons.landingCycle(from, standing(1977, 5684, 5)), 86);
  assert.equal(Weapons.hitDelay(from, standing(1977, 5684, 5)), 2);
  // The spider (1x1): 56 / 66 / 76 / 86 at 1-4 tiles; next to it, as next to a rat, bat or scorpion, 56.
  assert.deepEqual([1, 2, 3, 4].map((tiles) => Weapons.landingCycle(from, standing(1979 + tiles, 5692))), [56, 66, 76, 86]);
  assert.deepEqual([1, 2, 3, 4, 7].map((tiles) => Weapons.hitDelay(from, standing(1979 + tiles, 5692)) + 1), [2, 3, 3, 3, 4],
    'the splat ceil(landing / 30) ticks after the cast: 56 -> 2, 66-86 -> 3, 116 -> 4 (17 of 19 live casts)');
  for (let tiles = 1; tiles <= 10; tiles++) {
    const target = standing(1979 + tiles, 5692);
    assert.equal(Weapons.hitDelay(from, target) + 1, Math.ceil(Weapons.landingCycle(from, target) / 30), `the splat as it lands, ${tiles} tiles`);
  }
  assert.equal(Weapons.landingCycle(from, standing(1977, 5690, 5)), 56, 'under its body counts as one tile');
  assert.equal(Weapons.landingCycle(from, standing(1989, 5692)), 146, 'ten tiles');
});

/** A real player wielding the perfected corrupted staff, at (x, y) on the Gauntlet's floor. */
function staffCaster(t, x, y) {
  const core = Shared.core();
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername('staffcast'); p.setAttribute('bot-skip-persistence', true);
  assert.equal(core.World.getPlayers().add(p), true);
  p.setLocation(new Location(x, y, 1));
  p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(23854, 1));
  t.after(() => { core.TaskManager.cancelTasks(p); core.World.getPlayers().removes(p); });
  return p;
}

test("the Gauntlet staff's cast goes out as live's: heights 92 -> 60 on the wire, angle 16, progress 64, synth 178 (rsprox 3285)", (t) => {
  const { PacketSender } = require('../dist/net/packet/PacketSender');
  const caster = staffCaster(t, 1979, 5692);
  const spell = Weapons.spellFor(caster);
  const target = standing(1977, 5684, 5);
  const projectile = spell.castProjectile(caster, target);
  const sent = [];
  const sender = new PacketSender({ getSession: () => ({ sendClientPacket: (packet) => { sent.push(packet); return true; } }) });
  const timing = projectile.getTiming();
  sender.sendProjectile(caster.getLocation(), target.getLocation(), 0, timing.endCycleOffset, projectile.projectileId,
    projectile.startHeight, projectile.endHeight, null, timing.startCycleOffset, projectile.angle, projectile.progress);
  const packet = sent[0].subarray(sent[0].length - 29);
  assert.deepEqual([packet.readUInt16BE(7), packet.readUInt16BE(14), packet[16], packet.readUInt16BE(17), packet.readUInt16BE(19), packet.readUInt16BE(21)],
    [92, 60, 16, 64, 51, 86], 'start height, end height, angle, progress, launch, landing');
  assert.equal(projectile.projectileId, 1723);
  const cast = spell.startGraphic();
  assert.deepEqual([cast.getId(), cast.getHeight()], [1722, 92]);
  assert.equal(spell.castSound().getId(), 178);
});

test("the Gauntlet staff's impact or splash goes with the cast, delayed to the landing, and the landing sends neither again (rsprox 3285)", (t) => {
  const core = Shared.core();
  const sounds = [];
  t.mock.method(core.Sounds, 'playAreaSound', (sound) => sounds.push([sound.soundId, sound.delay, sound.radius, sound.x, sound.y]));
  t.mock.method(core.Sounds, 'playAreaSoundAt', (_at, sound) => sounds.push([sound.getId(), 'at the landing']));
  const caster = staffCaster(t, 1979, 5692);
  const method = Weapons.staffMethod();
  for (const accurate of [true, false]) {
    sounds.length = 0;
    const roll = t.mock.method(core.PendingHit.prototype, 'isAccurate', () => accurate);
    const npc = new core.NPC(9040, new Location(1982, 5692, 1)); // a corrupted rat, 3 tiles east
    const graphics = [];
    const perform = npc.performGraphic.bind(npc);
    npc.performGraphic = (graphic) => { graphics.push(graphic); perform(graphic); };
    assert.equal(method.canAttack(caster, npc), true);
    const [hit] = method.hits(caster, npc);
    assert.equal(hit.getDelay(), 2, '76 cycles: queued 2 out, the splat 3 ticks after the cast');
    assert.equal(core.CombatFactory.hitProcessingDelay(hit), 1, 'a hit on an NPC shows a tick after its delay');
    assert.deepEqual(graphics.map((graphic) => [graphic.getId(), graphic.getDelay(), graphic.getHeight()]), [accurate ? [1724, 76, 60] : [85, 76, 124]]);
    assert.deepEqual(sounds, [[accurate ? 1460 : 227, 76, 10, 1982, 5692]]);
    method.handleAfterHitEffects(hit);
    assert.equal(graphics.length, 1, 'no second graphic at the landing');
    assert.equal(sounds.length, 1, 'no second sound at the landing');
    roll.mock.restore();
  }
});

test('the Gauntlet creatures play no hit reaction, live\'s attack and death animations and the dark beast\'s shot (rsprox 3276, 3285, 1158)', () => {
  const defs = require('../data/definitions/npc-combat-defs.json').npcs;
  for (let id = 9026; id <= 9034; id++) {
    for (const base of [id, id + 14]) assert.equal(defs[base].anims.block, -1, `${defs[base].name} plays no block animation`);
  }
  for (const [offset, attack, death] of [[0, 4933, 8334], [1, 8339, 8338], [2, 4915, 4917], [3, 6376, 6377], [4, 6254, 6256], [5, 6559, 8335],
    [6, 4925, 4929], [7, 81, 92], [8, 2731, 2733]]) {
    for (const base of [9026 + offset, 9040 + offset]) assert.deepEqual([defs[base].anims.attack, defs[base].anims.death], [attack, death], defs[base].name);
  }  // The dark beast's shot: crystal_dark_beast_range_travel (1705, corrupted 1706) at 76 -> 94 on the wire, angle 8, progress 128.
  const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
  for (const [id, projectile] of [[9034, 1705], [9048, 1706]]) {
    const arc = NpcDefinitionLoader.projectileArc(defs[id].projectileArc);
    assert.deepEqual([defs[id].projectile, arc.startHeight * 4, arc.endHeight * 4, arc.angle, arc.progress], [projectile, 76, 94, 8, 128], defs[id].name);
  }
});

test('::gauntletgear sets up a Hunllef loadout of a tier during a run', () => {
  bindHooks();
  const commands = {};
  Commands({ ...fakeApi(), registerCommand: (name, handler) => { commands[name] = handler; } });
  const { player, run } = startedRun('Geared', { random: seeded(3) });
  try {
    commands.gauntletgear({ player, parts: ['gauntletgear', 'attuned'] });
    const items = Items.itemsFor('regular');
    assert.equal(Hunllef.armourTier(player, 'regular'), 2);
    assert.equal(player.equipment.slots[3]?.id, items.bow[1]);
    assert.ok(player.inventory.contains(items.staff[1]) && player.inventory.contains(items.halberd[1]));
    assert.equal(player.inventory.getAmount(23885), 4);
    assert.equal(player.inventory.getFreeSlots(), 0, 'the rest is food');
  } finally {
    run.end('exit', { fade: false });
  }
});

test('the Hunllef faces its challenger and walks in until they are within 5 tiles', () => {
  const { player, run, fight } = bossRun('Kiter');
  try {
    fight.stop();
    assert.ok(fight.npc.flags.has('interaction:keep'), 'keeps facing at any range');
    // Far corner of the arena.
    player.moveTo(fight.arenaTile(0, 0));
    fight.npc.location = fight.arenaTile(7, 7);
    const start = fight.distanceTo(player);
    assert.ok(start > 5);
    for (let i = 0; i < 20; i++) fight.approach(player);
    assert.equal(fight.distanceTo(player), 5, 'closes in and holds at 5');
    assert.ok(fight.arenaTile(0, 0).getX() <= fight.npc.getLocation().getX(), 'still inside the arena');
    fight.npc.interacting = null;
    run.hunllef.task = null;
    run.hunllef.start();
    assert.equal(fight.npc.interacting, player, 'faces its target');
  } finally {
    run.end('exit', { fade: false });
  }
});


// ------------------------------------------------------------------ rewards

const Rewards = require('../plugins/minigames/gauntlet/Rewards.Gauntlet');

test('the reward follows the Wiki: completion, else the run\'s points; the platform gives nothing', () => {
  const run = { points: 0 };
  assert.equal(Rewards.rewardFor(run, 'completed'), 'completed');
  assert.equal(Rewards.rewardFor({ points: 999 }, 'exit'), null, 'leaving by the teleport platform');
  assert.equal(Rewards.rewardFor({ points: 50 }, 'death'), 'incomplete');
  assert.equal(Rewards.rewardFor({ points: 49 }, 'escape'), 'junk');
  assert.equal(Rewards.rewardFor({ points: 0 }, 'death'), null);
  // The main tables' weights are the Wiki's x/24, doubled.
  for (const mode of ['regular', 'corrupted']) {
    assert.equal(Rewards.MAIN[mode].reduce((sum, row) => sum + row[3], 0), 48, mode);
  }
});

test('a completed chest: shards and two (corrupted three) main rolls, the cape once', () => {
  const regular = Rewards.rollReward({ mode: 'regular', kind: 'completed' }, false, seeded(5));
  const shards = regular.find((item) => item.id === Rewards.ID.CRYSTAL_SHARD).amount;
  assert.ok(shards >= 5 && shards <= 9);
  assert.equal(regular.filter((item) => item.id !== Rewards.ID.CRYSTAL_SHARD && !Rewards.TERTIARY.regular.some(([id]) => id === item.id)).length, 2);
  const corrupted = Rewards.rollReward({ mode: 'corrupted', kind: 'completed' }, false, seeded(6));
  assert.ok(corrupted.some((item) => item.id === Rewards.ID.GAUNTLET_CAPE), 'the cape, not owned yet');
  assert.ok(!Rewards.rollReward({ mode: 'corrupted', kind: 'completed' }, true, seeded(6)).some((item) => item.id === Rewards.ID.GAUNTLET_CAPE), 'not twice');
  const lucky = Rewards.rollReward({ mode: 'regular', kind: 'completed' }, false, () => 0);
  assert.ok(lucky.some((item) => item.id === Rewards.ID.YOUNGLLEF), 'every tertiary item rolls on its own');
  assert.equal(Rewards.rollReward({ mode: 'regular', kind: 'junk' }, false, seeded(1)).length, 1);
  assert.equal(Rewards.rollReward({ mode: 'regular', kind: 'incomplete' }, false, seeded(1)).length, 1);
});

// Wiki, Reward Chest (The Gauntlet) Tertiary: the elite clue is 1/25 (regular) and 1/20
// (corrupted), and 5% likelier with the Elite Combat Achievements tier (1/23 and 1/19).
// Driven through the real chest delivery (openChest -> deliverChest -> eliteCaMet), with a
// combat-achievements:tier stand-in like the Barrows chest test's: deleting that wiring
// (or the tier question) makes the tiered deliveries miss the clue and fails here. Each
// mode's draw lies inside its tiered odds but outside its base odds.
test('the Elite Combat Achievements tier improves the chest elite clue odds', () => {
  bindPrep();
  const origEmit = Shared.api().emitCustomEvent;
  Shared.api().emitCustomEvent = (name, event) => {
    if (name === 'combat-achievements:tier') Object.assign(event, event.player?.caTiers?.[event.tier] ?? {});
    return origEmit?.(name, event);
  };
  try {
    for (const [mode, draw] of [['regular', 0.042], ['corrupted', 0.051]]) {
      const lootOf = (eliteCa) => {
        const player = fakePlayer(`Clue${mode}${eliteCa}`);
        if (eliteCa) player.caTiers = { elite: { currentThresholdMet: true } };
        Rewards.setReward(player, mode, 'completed');
        Rewards.openChest(player, () => draw); TaskManager.process(); // the loot a tick after the open
        assert.equal(Rewards.waitingReward(player), null, `${mode} chest delivered`);
        return player.inventory.getAmount(Rewards.ID.CLUE_ELITE);
      };
      assert.equal(lootOf(false), 0, `${mode} clue misses at the base odds`);
      assert.equal(lootOf(true), 1, `${mode} clue hits with the tier`);
    }
  } finally {
    Shared.api().emitCustomEvent = origEmit;
  }
});

test('points come from kills, crafting and cooking', () => {
  bindPrep();
  const { player, run } = startedRun('Pointer', { random: seeded(13) });
  try {
    Monsters.rollDrops(run, player, 9026);
    Monsters.rollDrops(run, player, 9029);
    Monsters.rollDrops(run, player, 9032);
    assert.equal(run.points, 2 + 5 + 10);
    const items = Items.itemsFor('regular');
    player.inventory.adds(items.frame);
    const bowl = run.map.getTemplateObjects(run.map.roomTile(run.map.room(run.map.start.x, run.map.start.y), 3, 12))[0];
    interact('Singing Bowl', 'Sing-crystal', player, bowl);
    player.menu.execute(items.staff[0], 1);
    assert.equal(run.points, 17 + 2, 'a basic item');
    player.inventory.adds(items.rawPaddlefish);
    interact('Range', 'Cook', player, null);
    ticks(1);
    assert.equal(run.points, 19, 'the fish is two ticks after reaching the range');
    ticks(1);
    assert.equal(run.points, 19 + 1, 'cooking a paddlefish');
  } finally {
    run.end('exit', { fade: false });
  }
});

test('the chest gives the waiting reward once, and needs a free slot', () => {
  bindPrep();
  const player = fakePlayer('Opener');
  Rewards.setReward(player, 'regular', 'completed');
  assert.equal(player.varbits.get(9179), 1, 'the chest shows loot');
  while (player.inventory.getFreeSlots() > 0) player.inventory.adds(1);
  Rewards.openChest(player, seeded(2)); TaskManager.process(); // the loot a tick after the open
  assert.ok(Rewards.waitingReward(player), 'kept for later');
  player.inventory.resetItems();
  const tracked = [];
  const origEmit = Shared.api().emitCustomEvent;
  Shared.api().emitCustomEvent = (name, payload) => {
    if (name === 'loot-tracker:add') tracked.push(payload);
    return origEmit?.(name, payload);
  };
  try {
    Rewards.openChest(player, seeded(2)); TaskManager.process(); // the loot a tick after the open
    assert.ok(player.inventory.contains(Rewards.ID.CRYSTAL_SHARD));
    assert.equal(Rewards.waitingReward(player), null);
    assert.equal(player.varbits.get(9179), 0);
    assert.equal(tracked.length, 1);
    assert.equal(tracked[0].source, 12);
    assert.equal(tracked[0].category, 3);
    assert.ok(tracked[0].items.length > 0);
    Rewards.openChest(player, seeded(2)); TaskManager.process(); // the loot a tick after the open
    assert.equal(tracked.length, 1, 'reopening empty chest tracks nothing');
  } finally {
    Shared.api().emitCustomEvent = origEmit;
  }
});

test('completing a run: messages, a personal best, the world\'s totals and the scoreboard', () => {
  const { player, run, fight } = bossRun('Champion');
  ticks(5);
  hooks.npcDeathHandler({ npc: fight.npc, npcId: fight.npc.getId(), killer: player });
  ticks(6);
  assert.ok(player.messages.some((m) => m.startsWith('Challenge duration:')));
  assert.ok(player.messages.some((m) => m.startsWith('Preparation time:')));
  assert.ok(player.messages.some((m) => m.includes('Gauntlet completion count is')));
  assert.ok(player.messages.includes('Your reward awaits you in the nearby chest.'));
  assert.ok(Run.statsOf(player).bestTicks.regular > 0);
  assert.equal(Rewards.waitingReward(player)?.kind, 'completed');
  const world = JSON.parse(fs.readFileSync(scoreboardFile, 'utf8'));
  assert.ok(world.regular.completions >= 1 && world.regular.bestTicks > 0);

  Scoreboard.readScoreboard(player, Run.statsOf(player));
  const line = (component) => player.strings.get((639 << 16) | component);
  assert.equal(line(5), 'The Gauntlet');
  assert.equal(line(6), 'Your Completions:');
  assert.equal(line(18), 'The Corrupted Gauntlet');
  assert.match(line(15), /^\d+:\d\d\.\d\d$/, 'your best time');
});

test('the lobby chest opens by its multiloc id, and ::gauntletreward fills it', () => {
  bindHooks();
  const commands = {};
  Commands({ ...fakeApi(), registerCommand: (name, handler) => { commands[name] = handler; } });
  const player = fakePlayer('ChestTester');
  commands.gauntletreward({ player, parts: ['gauntletreward', 'corrupted'] });
  assert.deepEqual(Rewards.waitingReward(player), { mode: 'corrupted', kind: 'completed' });
  // The click carries the multiloc's id (37341), as the server logged.
  hooks.objects['Reward Chest'].Open({ player, objectId: 37341 });
  TaskManager.process(); // the loot a tick after the open, which takes the reward
  assert.equal(Rewards.waitingReward(player), null, 'opened');
  assert.ok(player.inventory.contains(Rewards.ID.GAUNTLET_CAPE));
});

test('a login in another copied instance is not taken for a Gauntlet run: only the run attribute counts', () => {
  bindHooks();
  const player = fakePlayer('Visitor');
  // The Mad Angel's cathedral (any TemplatedInstanceArea) shares the Gauntlet's tile range.
  player.location = new Location(8400, 1655, 0);
  for (const hook of hooks.login) hook({ player });
  assert.equal(player.location.getX(), 8400, 'left where the other instance put them');
  assert.ok(!player.messages.some((message) => message.includes('no longer available')));
});

test("a chest reward that overflows to the floor keeps its own ground options; other overflow keeps the defaults", () => {
  bindPrep();
  const ORB = PluginManager.getCoreApi().ItemIdentifiers.TIRANNWN_ECHO_ORB;
  const ground = { goesGlobal: false, despawnDelay: 18000 };
  let addOrb = true;
  nativeApi.onCustomEvent('npc-drops:roll', (event) => {
    if (addOrb && event.source === 'Corrupted Hunllef') event.drops.push({ itemId: ORB, id: ORB, amount: 1, ground });
  });
  const player = fakePlayer('Overflow');
  try {
    Rewards.setReward(player, 'corrupted', 'completed');
    while (player.inventory.getFreeSlots() > 1) player.inventory.adds(1);
    hooks.groundOptions = [];
    Rewards.openChest(player, seeded(3)); TaskManager.process(); // the loot a tick after the open
    const orb = hooks.groundOptions.find((entry) => entry.id === ORB);
    assert.ok(orb, 'the orb overflowed to the floor');
    assert.deepEqual(orb.options, ground);
    const others = hooks.groundOptions.filter((entry) => entry.id !== ORB);
    assert.ok(others.length > 0, 'other rewards overflowed too');
    for (const entry of others) assert.deepEqual(entry.options, {}, 'the usual floor lifetime');
  } finally {
    addOrb = false;
  }
});

test('the chest gives the cape over a cape placeholder in a real bank, and not over a banked cape', () => {
  bindHooks();
  const { Item } = Shared.core();
  const sender = new Proxy({}, { get: (_target, key) => key === 'getVarbit' || key === 'getVarp' ? () => 0 : () => sender });
  const open = (amount) => {
    const player = new Player(null);
    player.setUsername('CapePlaceholder' + amount);
    player.getPacketSender = () => sender;
    player.getBank(0).setItem(0, new Item(Rewards.ID.GAUNTLET_CAPE, amount));
    assert.equal(player.getBank(0).contains(Rewards.ID.GAUNTLET_CAPE), true, 'the real bank holds the cape id');
    Rewards.setReward(player, 'corrupted', 'completed');
    Rewards.openChest(player, seeded(6)); TaskManager.process(); // the loot a tick after the open
    return player.getInventory().contains(Rewards.ID.GAUNTLET_CAPE);
  };
  assert.equal(open(0), true, 'a placeholder (amount 0) is no cape');
  assert.equal(open(1), false, 'a banked cape is owned');
});

// ------------------------------------------------------------------ the Echo (Leagues VI)

const EchoHunllef = require('../plugins/minigames/gauntlet/EchoHunllef.Gauntlet');
const EchoRun = require('../plugins/minigames/gauntlet/Echo.Gauntlet');

/** An Echo run past its entry fade: EchoBosses' side answered as it does (1,100 hitpoints). */
function echoRun(name, { random = seeded(91), complete = null } = {}) {
  const api = bindHooks(), player = fakePlayer(name), events = [];
  api.emitCustomEvent = (event, payload) => {
    events.push({ name: event, payload });
    if (event === 'echo-boss:configure') {
      const npc = payload.npc;
      payload.configured = true;
      if (!npc.roles) npc.hitpoints = 1100;
      npc.getMaxHitpoints = () => 1100;
      npc.graphics ??= [];
      npc.performGraphic = (graphic) => npc.graphics.push(graphic.getId?.() ?? graphic.id);
      npc.roles = [...(npc.roles ?? []), payload.role];
    }
    if (event === 'echo-boss:completed') complete?.(payload);
  };
  const run = Run.startRun(player, { corrupted: true, random, echo: { token: `${name}-token` } });
  ticks(3);
  const fight = run.hunllef;
  fight.accurate = () => true;
  fight.turnOffPrayers = (target) => target.prayers.fill(false);
  return { api, player, run, fight, events };
}
const echoIds = () => EchoHunllef.ids();
/** The arena tile of a loop step. */
const loopTile = (fight, step) => fight.arenaTile(...EchoHunllef.LOOP[step % EchoHunllef.LOOP.length]);

test('Echo Hunllef: the player arrives at the boss room door with the Echo kit, the fight waits for the barrier', () => {
  const sides = new Set();
  for (let seed = 1; seed <= 40 && sides.size < 4; seed++) {
    const { player, run, fight } = echoRun(`EchoArrive${seed}`, { random: seeded(seed * 7919) });
    try {
      assert.equal(run.stage, 'prep', 'no preparation, but the fight starts at the barrier');
      assert.ok(player.messages.includes('You enter the Gauntlet.'));
      assert.ok(!player.interfaces.includes(Shared.INTERFACE.TIMER), 'no preparation timer');
      const start = run.map.room(run.map.start.x, run.map.start.y), corner = run.map.roomTile(start, 0, 0);
      const at = [player.getLocation().getX() - corner.getX(), player.getLocation().getY() - corner.getY()];
      const dx = 3 - run.map.start.x, dy = 3 - run.map.start.y;
      sides.add(`${dx},${dy}`);
      // Live: the start room's tile at the door, 7 along and 1 in from the boss room's side.
      assert.deepEqual(at, [dx > 0 ? 14 : dx < 0 ? 1 : 7, dy > 0 ? 14 : dy < 0 ? 1 : 7]);
      const kit = Items.MODES.corrupted;
      assert.equal(player.equipment.slots[3].id, kit.halberd[2], 'the halberd is wielded');
      assert.deepEqual([0, 4, 7].map((slot) => player.equipment.slots[slot].id), [kit.helm[2], kit.body[2], kit.legs[2]]);
      const fish = Items.SHARED.paddlefish;
      assert.deepEqual(player.inventory.slots.slice(0, 19).map((slot) => slot?.id),
        [kit.bow[2], fish, fish, I.EGNIOL_POTION_4_, kit.staff[2], fish, fish, I.EGNIOL_POTION_4_, I.CRYSTAL_DAGGER_PERFECTED_, ...Array(10).fill(fish)]);
      assert.ok(fight.npc.animations.includes(echoIds().seqs.spawn), 'it rises as the player arrives');
    } finally {
      run.end('exit');
    }
  }
  assert.equal(sides.size, 4, 'the start room can be on any side');
});

test('Echo Hunllef: 5 ticks in it prays against everything and the first orange tornado walks the loop', () => {
  const { run, fight } = echoRun('EchoTriple');
  try {
    while (fight.ticks < 4) ticks(1);
    assert.notEqual(fight.npc.headIcon, EchoHunllef.HEAD_ICON_ALL);
    ticks(1);
    assert.equal(fight.ticks, 5);
    assert.equal(fight.npc.headIcon, EchoHunllef.HEAD_ICON_ALL, 'the triple prayer on its 5th tick');
    assert.equal(fight.orange.length, 1);
    assert.equal(fight.orange[0].npc.id, echoIds().npcs.orange);
    const step = fight.orange[0].step;
    ticks(3);
    assert.ok(fight.orange[0].npc.getLocation().equals(loopTile(fight, step + 3)), 'a step a tick along the loop');
    assert.equal(fight.attacks, 0, 'no attacks before the barrier');
    // Its triple prayer stops everything but prayer penetration.
    const blocked = playerHit('ranged', 20), pierced = playerHit('magic', 20, true);
    fight.onHit(blocked); fight.onHit(pierced);
    assert.equal(blocked.parts[0].damage, 0);
    assert.equal(pierced.parts[0].damage, 20);
    assert.equal(fight.triple, true, 'still praying all three');
  } finally {
    run.end('exit');
  }
});

test("Echo Hunllef: Crystalline Severance takes its prayer down; its hits land, and the player's next attack sets its prayer", () => {
  const { player, run, fight } = echoRun('EchoSever');
  try {
    while (fight.ticks < 5) ticks(1);
    run.startBossPhase();
    const melee = { type: () => CombatType.MELEE }, magic = { type: () => CombatType.MAGIC };
    // The special's own swing starts while it still prays all three.
    EchoRun.attackStarted({ attacker: player, target: fight.npc, method: melee });
    EchoRun.sever({ target: fight.npc });
    assert.equal(fight.triple, false);
    assert.equal(fight.protecting, null, 'the special itself sets nothing');
    assert.equal(fight.npc.headIcon, -1);
    assert.ok(fight.npc.graphics.includes(echoIds().spotanims.severance), 'the lightning strike');
    for (const amount of [12, 9]) {
      const hit = playerHit('melee', amount);
      fight.onHit(hit);
      assert.equal(hit.parts[0].damage, amount, "the special's two hits land");
    }
    EchoRun.attackStarted({ attacker: player, target: fight.npc, method: magic });
    assert.equal(fight.protecting, 'magic', "it prays against the next attack's style as it starts");
    assert.equal(fight.npc.headIcon, Hunllef.HEAD_ICON.magic);
    const next = playerHit('magic', 15);
    fight.onHit(next);
    assert.equal(next.parts[0].damage, 0, 'so that attack does nothing');
    for (let i = 0; i < 6; i++) fight.onHit(playerHit('ranged', 1));
    assert.equal(fight.protecting, 'ranged', 'and switches every 6th off-prayer hit as normal');
  } finally {
    run.end('exit');
  }
});

test('Echo Hunllef: its shots leave from its tile nearest the player, landing 5 cycles a tile from there', () => {
  const { player, run, fight } = echoRun('EchoShots');
  try {
    const corner = fight.npc.getLocation();
    player.moveTo(corner.transform(2, -3));
    assert.ok(fight.shotSource(player).equals(corner.transform(2, 0)), 'the middle of its south side');
    assert.equal(fight.shotDistance(player), 3);
    player.moveTo(corner.transform(-2, 7));
    assert.ok(fight.shotSource(player).equals(corner.transform(0, 4)), 'its north-west corner');
    assert.equal(fight.shotDistance(player), 3);
  } finally {
    run.end('exit');
  }
});

test('Echo Hunllef: the prayer-disabling attack opens a Magic run after a plain Ranged run, never after the inversion', () => {
  const { player, run, fight } = echoRun('EchoDisable');
  try {
    run.startBossPhase();
    fight.nextAttack = Infinity; fight.nextSummon = Infinity;
    const kinds = [];
    const spy = (name) => { const real = fight[name].bind(fight); fight[name] = (p) => { kinds.push(name); return real(p); }; };
    for (const name of ['standardAttack', 'disablingAttack', 'inversion']) spy(name);
    // A plain 4th Ranged attack (0.7 is above 2/3), then 0.5: below the first Magic attack's chance.
    fight.style = 'ranged'; fight.attacks = 3; fight.random = () => 0.7;
    fight.attack(player); fight.random = () => 0.5; fight.attack(player);
    assert.deepEqual(kinds, ['standardAttack', 'disablingAttack']);
    kinds.length = 0;
    fight.style = 'ranged'; fight.attacks = 3; fight.random = () => 0.1;
    fight.attack(player); fight.attack(player);
    assert.deepEqual(kinds, ['inversion', 'standardAttack'], 'after the inversion its first Magic attack is a plain one');
    assert.equal(fight.disableChance(1), 0.12, 'later in a run now and then');
  } finally {
    run.end('exit');
  }
});

test('Echo Hunllef: an attack every 4 ticks from 3 after the barrier, two shots and two hits; the switch adds a tick', () => {
  const { player, run, fight } = echoRun('EchoCycle', { random: () => 0.9 });
  try {
    fight.nextSummon = Infinity;
    run.startBossPhase();
    const at = [];
    let last = fight.attacks;
    for (let tick = 1; tick <= 40; tick++) {
      ticks(1);
      if (fight.attacks !== last) { at.push(tick); last = fight.attacks; }
    }
    assert.deepEqual(at.slice(0, 9), [3, 7, 11, 15, 20, 24, 28, 32, 37]);
    assert.ok(fight.npc.animations.includes(echoIds().seqs.toMagic), 'the transition to Magic');
    assert.ok(fight.npc.animations.includes(echoIds().seqs.toRanged), 'and back');
    assert.ok(player.damage.length >= 14, `two hits per attack (${player.damage.length})`);
  } finally {
    run.end('exit');
  }
});

test("Echo Hunllef: the normal fight's cues: the growl before a style change, the transition sound once, the summon's and stomp's sounds (237/01158)", () => {
  const GROWLS = [6996, 6997], TRANSITION = 6994;
  const cues = (effects) => effects.filter(([id]) => GROWLS.includes(id) || id === TRANSITION);
  {
    const { player, run, fight } = echoRun('EchoCues', { random: () => 0.9 });
    try {
      fight.nextSummon = Infinity;
      run.startBossPhase();
      const heard = {}, animated = {};
      for (let tick = 1; tick <= 36; tick++) {
        player.effects = [];
        const before = fight.npc.animations.length;
        ticks(1);
        heard[tick] = cues(player.effects);
        animated[tick] = fight.npc.animations.slice(before);
      }
      // Ranged attacks on ticks 3, 7, 11 and 15; Magic ones on 20, 24, 28 and 32.
      assert.deepEqual(heard[14], [[6997, 0]], 'the growl 3 ticks after the third Ranged attack, naming Magic');
      assert.deepEqual(heard[17], [[TRANSITION, 0]], 'the transition sound once, 2 ticks after the fourth');
      assert.ok(animated[17].includes(echoIds().seqs.toMagic));
      assert.deepEqual(heard[31], [[6996, 0]], 'the growl before it turns back to Ranged');
      assert.deepEqual(heard[34], [[TRANSITION, 0]]);
      assert.ok(animated[34].includes(echoIds().seqs.toRanged));
      for (let tick = 1; tick <= 36; tick++) {
        if (![14, 17, 31, 34].includes(tick)) assert.deepEqual(heard[tick], [], `no cue on tick ${tick}`);
      }
    } finally {
      run.end('exit');
    }
  }
  {
    // The summon's three sounds with its animation.
    const { player, run, fight } = echoRun('EchoCuesSummon', { random: seeded(7) });
    try {
      run.startBossPhase();
      fight.nextAttack = Infinity;
      let summoned = false;
      for (let i = 0; i < 20 && !summoned; i++) {
        player.effects = [];
        const before = fight.npc.animations.length;
        fight.attack(player);
        summoned = fight.npc.animations.slice(before).includes(echoIds().seqs.summon);
      }
      assert.ok(summoned, 'a summon in its first 20 attacks');
      for (const sound of [[4180, 0], [3752, 60], [975, 65]]) assert.ok(player.effects.some(([id, delay]) => id === sound[0] && delay === sound[1]), `synth ${sound[0]}`);
    } finally {
      run.end('exit');
    }
  }
  {
    // The stomp: live's line (23 of 23) and sounds at once, the damage 2 ticks on (22 of 23).
    const { player, run, fight } = echoRun('EchoCuesStomp');
    try {
      run.startBossPhase();
      player.moveTo(fight.npc.getLocation().transform(1, 1));
      player.effects = []; player.damage.length = 0; player.messages.length = 0;
      fight.attack(player);
      assert.deepEqual(player.effects, [[4180, 0], [3752, 60]]);
      assert.deepEqual(player.messages, ["You're trampled beneath the Hunllef."]);
      ticks(1);
      assert.equal(player.damage.length, 0, 'not the tick after');
      ticks(1);
      assert.equal(player.damage.length, 1, 'the damage 2 ticks on');
    } finally {
      run.end('exit');
    }
  }
});

test('Echo Hunllef: in perfected armour each hit is up to 35, or 7 against the right prayer, which needs two accuracy rolls', () => {
  const { player, run, fight } = echoRun('EchoCaps');
  try {
    assert.equal(fight.attackCap(true, 3, 'ranged'), 7);
    assert.equal(fight.attackCap(true, 3, 'magic'), 7);
    assert.equal(fight.attackCap(false, 3, 'ranged'), 35);
    assert.equal(fight.attackCap(false, 0, 'ranged'), 85, "the Wiki's max hit, unarmoured");
    run.startBossPhase();
    fight.nextAttack = Infinity;
    player.prayers[PrayerHandler.PROTECT_FROM_MISSILES] = true;
    fight.random = () => 0.999;
    fight.style = 'ranged';
    player.damage.length = 0;
    fight.standardAttack(player);
    ticks(4);
    assert.deepEqual(player.damage, [7, 7]);
    // Prayed: a second roll; unprayed: one.
    let rolls = 0;
    fight.accurate = () => { rolls++; return rolls % 2 === 1; };
    fight.hitPlayer(player, 'ranged', true, 3);
    assert.equal(rolls, 2, 'two rolls against the right prayer');
    assert.equal(player.damage.at(-1), 0, 'the second missed, so nothing');
    rolls = 0;
    fight.hitPlayer(player, 'ranged', false, 3);
    assert.equal(rolls, 1, 'one roll otherwise');
    assert.equal(player.damage.at(-1), 35);
  } finally {
    run.end('exit');
  }
});

test("Echo Hunllef: its shots read the protection prayer up as the attack's tick ends, not as they land (237/01158)", () => {
  const { player, run, fight } = echoRun('EchoPrayerAtFire');
  const missiles = PrayerHandler.PROTECT_FROM_MISSILES, magic = PrayerHandler.PROTECT_FROM_MAGIC;
  try {
    run.startBossPhase();
    fight.stop(); // only these attacks
    fight.random = () => 0.999;
    const tier = Hunllef.armourTier(player, fight.mode);
    const shot = (attack, clicks) => {
      player.damage.length = 0;
      attack();
      clicks();
      return player.damage;
    };
    fight.style = 'ranged';
    const ranged = () => fight.standardAttack(player);
    // 82 attacks whose prayer went up the tick after: 31% let a hit of 12 or more through, as with none up (33%).
    assert.deepEqual(shot(ranged, () => { ticks(1); player.prayers[missiles] = true; ticks(6); }), Array(2).fill(fight.attackCap(false, tier, 'ranged')),
      'a prayer up the tick after does not protect');
    // 128 whose prayer went up on the attack's own tick: 2%, as with it up throughout.
    player.prayers[missiles] = false;
    assert.deepEqual(shot(ranged, () => { player.prayers[missiles] = true; ticks(6); }), Array(2).fill(fight.attackCap(true, tier, 'ranged')),
      "a prayer up on the attack's own tick protects");
    assert.deepEqual(shot(ranged, () => { ticks(1); player.prayers[missiles] = false; ticks(6); }), Array(2).fill(fight.attackCap(true, tier, 'ranged')),
      'a prayer dropped after its tick still protects');
    // The prayer-disabling shot too.
    player.prayers[magic] = false;
    assert.deepEqual(shot(() => fight.disablingAttack(player), () => { player.prayers[magic] = true; ticks(6); }), [fight.attackCap(true, tier, 'magic')],
      "the disabling shot: up on the attack's own tick protects");
  } finally {
    run.end('exit');
  }
});

test("Echo Hunllef: an orange tornado that turns the prayer off the tick after an attack doesn't undo the attack's prayer (237/01158)", () => {
  const { player, run, fight } = echoRun('EchoPrayerOrange');
  const missiles = PrayerHandler.PROTECT_FROM_MISSILES;
  try {
    run.startBossPhase();
    fight.nextAttack = Infinity; fight.nextPattern = Infinity; fight.nextSummon = Infinity;
    while (fight.orange.length === 0) ticks(1);
    fight.random = () => 0.999;
    const tier = Hunllef.armourTier(player, fight.mode);
    const [, tornadoMax] = Hunllef.TORNADO_DAMAGE.corrupted[tier];
    const attack = (onTornado) => {
      player.damage.length = 0;
      player.prayers[missiles] = true;
      fight.style = 'ranged';
      fight.standardAttack(player);
      if (onTornado) player.moveTo(fight.orange[0].npc.getLocation());
      ticks(6);
      return player.damage;
    };
    const prayed = fight.attackCap(true, tier, 'ranged');
    assert.deepEqual(attack(false), [prayed, prayed], 'away from the tornado');
    // Seven such attacks hit 6 at most (ticks 10723, 25700, 29041, 30834, 33132, 33298, 35529).
    assert.deepEqual(attack(true), [tornadoMax, prayed, prayed], 'the tornado hurts and turns the prayer off, the shots stay prayed');
    assert.equal(player.prayers[missiles], false, 'the tornado turned the prayer off');
  } finally {
    run.end('exit');
  }
});

test('Echo Hunllef: the 4th Ranged attack is two times in three the inversion; it only hurts a praying player: up to 35, the same in prayer (237/01158: 178 of 269, 109 of 113)', () => {
  const { player, run, fight } = echoRun('EchoInvert');
  try {
    run.startBossPhase();
    fight.nextAttack = Infinity; fight.nextPattern = Infinity;
    const drained = [];
    player.getSkillManager = () => ({ decreaseCurrentLevel: (skill, amount) => drained.push(amount) });
    fight.random = () => 0.4;
    fight.style = 'ranged'; fight.attacks = 3; fight.nextSummon = Infinity;
    player.prayers[PrayerHandler.PROTECT_FROM_MAGIC] = true;
    player.damage.length = 0;
    fight.attack(player);
    fight.nextAttack = Infinity;
    assert.equal(fight.style, 'magic', 'the 4th of the Ranged attacks');
    ticks(3);
    assert.equal(player.damage.length, 1);
    assert.ok(player.damage[0] >= 19 && player.damage[0] <= 35, `up to 35, got ${player.damage[0]}`);
    assert.equal(drained.length, 1);
    assert.equal(drained[0], player.damage[0], 'the prayer drained is the damage dealt');
    assert.equal(player.prayers[PrayerHandler.PROTECT_FROM_MAGIC], false, 'prayers off');
    assert.ok(player.messages.includes('<col=ef1020>Your sacred connection is painfully severed!</col>'));
    // Unprayed it does nothing.
    player.damage.length = 0; player.messages.length = 0;
    fight.inversion(player);
    ticks(3);
    assert.deepEqual(player.damage, [0]);
    assert.ok(!player.messages.some((m) => m.includes('severed')));
    // The rest of the time it is a normal attack: the chance is 0.66, not the Wiki's half.
    fight.random = () => 0.65;
    fight.style = 'ranged'; fight.attacks = 3;
    fight.attack(player);
    assert.equal(fight.style, 'magic', 'a roll of 0.65 is still the inversion');
    fight.nextAttack = Infinity;
    ticks(3);
    fight.random = () => 0.67;
    fight.style = 'ranged'; fight.attacks = 3;
    player.damage.length = 0;
    fight.attack(player);
    fight.nextAttack = Infinity;
    ticks(3);
    assert.equal(player.damage.length, 2, 'a normal two-hit attack otherwise');
  } finally {
    run.end('exit');
  }
});

test("Echo Hunllef: at 75%, 50% and 25% it prays all three again at the player's next attack, and an orange tornado joins the loop", () => {
  const { player, run, fight } = echoRun('EchoThresholds');
  try {
    while (fight.ticks < 5) ticks(1);
    run.startBossPhase();
    fight.nextSummon = Infinity;
    const magic = { type: () => CombatType.MAGIC };
    const spacing = [];
    for (const [hp, expected] of [[835, 2], [560, 3], [285, 4]]) {
      fight.triple = false; fight.protecting = 'magic';
      fight.npc.hitpoints = hp;
      const hit = playerHit('ranged', 10);
      fight.onHit(hit);
      fight.npc.hitpoints -= hit.parts[0].damage;
      ticks(2);
      assert.equal(fight.triple, false, `${hp}: not on the hit that crosses`);
      EchoRun.attackStarted({ attacker: player, target: fight.npc, method: magic });
      assert.equal(fight.triple, true, 'at the next attack');
      assert.ok(fight.npc.animations.at(-1) === echoIds().seqs.spawn);
      assert.equal(fight.nextAttack - fight.ticks, 6, 'its next attack 6 ticks later');
      assert.equal(fight.orange.length, expected - 1, 'the tornado comes a tick after');
      ticks(1);
      assert.equal(fight.orange.length, expected);
      spacing.push((fight.orange[expected - 1].step - fight.orange[0].step + 88) % 88);
    }
    assert.deepEqual(spacing, [44, 66, 22], 'four end up evenly spaced');
    fight.npc.hitpoints = 100;
    fight.onHit(playerHit('ranged', 1));
    EchoRun.attackStarted({ attacker: player, target: fight.npc, method: magic });
    ticks(2);
    assert.equal(fight.orange.length, 4, 'no more after the third');
  } finally {
    run.end('exit');
  }
});

test("Echo Hunllef: a thrall's damage doesn't set a threshold off; the player's next hit does", () => {
  const { player, run, fight } = echoRun('EchoThrall');
  try {
    while (fight.ticks < 5) ticks(1);
    run.startBossPhase();
    fight.triple = false; fight.protecting = 'magic'; fight.nextSummon = Infinity;
    const thrall = { isPlayer: () => false };
    const minion = { ...playerHit('ranged', 300), getAttacker: () => thrall };
    fight.onHit(minion);
    fight.npc.hitpoints -= 300;
    EchoRun.attackStarted({ attacker: player, target: fight.npc, method: { type: () => CombatType.RANGED } });
    assert.equal(fight.triple, false, 'below 75% from a thrall alone: nothing');
    fight.onHit(playerHit('ranged', 1));
    EchoRun.attackStarted({ attacker: player, target: fight.npc, method: { type: () => CombatType.RANGED } });
    assert.equal(fight.triple, true, "the player's own hit counts");
    // One hit past two thresholds: one re-prayer, two orange tornadoes.
    fight.triple = false; fight.npc.hitpoints = 560;
    const big = playerHit('ranged', 400);
    fight.onHit(big);
    fight.npc.hitpoints -= 400;
    const before = fight.orange.length;
    EchoRun.attackStarted({ attacker: player, target: fight.npc, method: { type: () => CombatType.RANGED } });
    ticks(2);
    assert.equal(fight.orange.length - before, 2);
  } finally {
    run.end('exit');
  }
});

test('Echo Hunllef: with its triple prayer still up a threshold still plays hunllef_spawn and holds its next attack 6 ticks (237/01158: 333 of 333)', () => {
  const { player, run, fight } = echoRun('EchoStillUp');
  try {
    while (fight.ticks < 5) ticks(1);
    run.startBossPhase();
    fight.nextSummon = Infinity;
    assert.equal(fight.triple, true);
    fight.npc.hitpoints = 830;
    fight.onHit(playerHit('magic', 10, true));
    fight.npc.hitpoints -= 10;
    const before = fight.npc.animations.length, oranges = fight.orange.length;
    EchoRun.attackStarted({ attacker: player, target: fight.npc, method: { type: () => CombatType.MAGIC } });
    assert.equal(fight.npc.animations.slice(before).includes(echoIds().seqs.spawn), true, 'the re-prayer animation');
    assert.equal(fight.triple, true, 'still praying all three');
    assert.equal(fight.nextAttack - fight.ticks, 6, 'its next attack 6 ticks later');
    ticks(1);
    assert.equal(fight.orange.length, oranges + 1, 'and the tornado joins');
  } finally {
    run.end('exit');
  }
});

test('Echo Hunllef: the nodes light nothing in the Echo: there is only the Hunllef', () => {
  const { player, run } = echoRun('EchoNodes');
  try {
    player.inventory.adds(Run.items().corrupted.sceptre, 1);
    const start = run.map.room(run.map.start.x, run.map.start.y);
    const side = GauntletMap.SIDES.find((s) => !run.map.room(start.gridX + s.dx, start.gridY + s.dy)?.special);
    const next = run.map.room(start.gridX + side.dx, start.gridY + side.dy);
    const node = run.map.getTemplateObjects(run.map.roomTile(start, side.dx > 0 ? 15 : side.dx < 0 ? 0 : 7, side.dy > 0 ? 15 : side.dy < 0 ? 0 : 7))[0]
      ?? { getLocation: () => run.map.roomTile(start, 7, 7), getDefinition: () => null, getFace: () => 0 };
    hooks.objects.Node.Light({ player, object: node, objectId: 0 });
    assert.equal(next.lit, false, 'the maze stays dark');
    assert.ok(player.messages.includes('There is only the echo hunllef in this Gauntlet. It awaits you.'));
  } finally {
    run.end('exit');
  }
});

test('Echo Hunllef: tornadoes hurt a player who ended the last tick on their tile: orange as a Corrupted tornado, prayer off; its own 5-10', () => {
  const { player, run, fight } = echoRun('EchoTornado');
  try {
    while (fight.ticks < 5) ticks(1);
    run.startBossPhase();
    fight.nextAttack = Infinity; fight.nextPattern = Infinity; fight.nextSummon = Infinity;
    player.prayers[PrayerHandler.PROTECT_FROM_MISSILES] = true;
    // Where the orange tornado will step to this tick: no hit yet.
    player.moveTo(loopTile(fight, fight.orange[0].step + 1));
    player.damage.length = 0;
    ticks(1);
    assert.deepEqual(player.damage, [], 'not on the tick it steps onto the player');
    ticks(1);
    assert.equal(player.damage.length, 1, 'but on the next');
    assert.ok(player.damage[0] >= 7 && player.damage[0] <= 15, `perfected armour: 7-15 (${player.damage})`);
    assert.ok(player.graphics.some((g) => g.getId() === echoIds().spotanims.orangeHit));
    assert.equal(player.prayers[PrayerHandler.PROTECT_FROM_MISSILES], false, 'prayer turned off');
    player.prayers[PrayerHandler.PROTECT_FROM_MISSILES] = true;
    player.moveTo(fight.arenaTile(6, 6));
    for (const [hp, count] of [[1100, 2], [600, 3], [300, 4]]) {
      fight.thresholds = 3;
      fight.npc.hitpoints = hp;
      fight.summonTornadoes(player);
      assert.ok(fight.npc.animations.includes(echoIds().seqs.summon));
      const before = fight.tornadoes.length;
      ticks(2);
      assert.equal(fight.tornadoes.length, before, 'not yet');
      ticks(1);
      assert.equal(fight.tornadoes.length - before, count, `${count} at ${hp}`);
    }
    assert.ok(fight.tornadoes.every((t) => t.npc.id === echoIds().npcs.tornado));
    player.damage.length = 0;
    player.moveTo(fight.tornadoes[0].npc.getLocation());
    fight.tickTornadoes(player);
    assert.ok(player.damage.length >= 1);
    assert.ok(player.damage.every((d) => d >= 5 && d <= 10), `perfected armour: 5-10 (${player.damage})`);
    assert.ok(player.graphics.some((g) => g.getId() === echoIds().spotanims.tornadoHit));
    assert.equal(player.prayers[PrayerHandler.PROTECT_FROM_MISSILES], true, 'prayer stays on');
    for (let i = 0; i < 25; i++) fight.tickTornadoes(player);
    assert.equal(fight.tornadoes.length, 0, 'gone after 20 ticks');
  } finally {
    run.end('exit');
  }
});

test('Echo Hunllef: an orange tile hurts a player who ended the last tick on it, 7-15 in perfected armour', () => {
  const { player, run, fight } = echoRun('EchoFloorHit');
  try {
    while (fight.ticks < 5) ticks(1);
    run.startBossPhase();
    fight.nextAttack = Infinity; fight.nextSummon = Infinity; fight.nextPattern = Infinity;
    fight.orange.length = 0;
    fight.floor.set('5,5', { x: 5, y: 5, orangeAt: fight.ticks + 1, clearAt: fight.ticks + 3, state: 'blue' });
    player.moveTo(fight.arenaTile(5, 5));
    player.damage.length = 0;
    ticks(1);
    assert.equal(fight.floor.get('5,5').state, 'orange');
    assert.deepEqual(player.damage, [], 'not on the tick it turns orange');
    ticks(1);
    assert.equal(player.damage.length, 1, 'the tick after');
    assert.ok(player.damage[0] >= 7 && player.damage[0] <= 15);
    ticks(1);
    assert.equal(player.damage.length, 2, 'and on the tick it clears, for the tick before');
    assert.equal(fight.floor.size, 0);
    ticks(1);
    assert.equal(player.damage.length, 2, 'then no more');
  } finally {
    run.end('exit');
  }
});

test("Echo Hunllef: a summon comes 6-11 attacks in, then every 9-14, never as a style's last attack", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const { player, run, fight } = echoRun(`EchoSummon${seed}`, { random: seeded(seed) });
    try {
      run.startBossPhase();
      fight.nextAttack = Infinity;
      const summons = [];
      for (let i = 0; i < 60; i++) {
        const before = fight.npc.animations.length;
        fight.attack(player);
        if (fight.npc.animations.slice(before).includes(echoIds().seqs.summon)) summons.push(i + 1);
      }
      assert.ok(summons[0] >= 6 && summons[0] <= 11, `first at ${summons[0]}`);
      for (const n of summons) assert.notEqual(n % 4, 0, `never the 4th of a style (${n})`);
      for (let i = 1; i < summons.length; i++) assert.ok(summons[i] - summons[i - 1] >= 9 && summons[i] - summons[i - 1] <= 15, `${summons}`);
    } finally {
      run.end('exit');
    }
  }
});

test('Echo Hunllef: the floor starts 7 ticks into the fight, each pattern as the last clears, faster by its thirds', () => {
  const { run, fight } = echoRun('EchoFloor');
  try {
    while (fight.ticks < 5) ticks(1);
    run.startBossPhase();
    fight.nextAttack = Infinity; fight.nextSummon = Infinity;
    const started = fight.ticks;
    while (fight.ticks < started + 6) ticks(1);
    assert.equal(fight.floor.size, 0);
    ticks(1);
    const tiles = [...fight.floor.values()];
    assert.equal(tiles.length, 36, 'a 6x6 square above two thirds');
    assert.equal(tiles[0].orangeAt - fight.ticks, 8, 'the first stays crimson 8 ticks');
    assert.equal(tiles[0].clearAt - tiles[0].orangeAt, 14, 'and orange 14');
    const sizes = (phase) => [...new Set(EchoHunllef.PATTERNS[phase].map((p) => p.length))].sort((a, b) => a - b);
    assert.deepEqual(sizes(0), [36]);
    assert.deepEqual(sizes(1), [36, 48, 72]);
    assert.deepEqual(sizes(2), [36, 52, 64, 80]);
    for (const [hp, warn, orange] of [[1100, 7, 10], [700, 5, 10], [300, 3, 6]]) {
      fight.npc.hitpoints = hp; fight.thresholds = 3;
      fight.floor.clear(); fight.nextPattern = fight.ticks + 1;
      ticks(1);
      const tile = [...fight.floor.values()][0];
      assert.equal(tile.orangeAt - fight.ticks, warn, `${hp}: crimson ${warn}`);
      assert.equal(tile.clearAt - tile.orangeAt, orange, `${hp}: orange ${orange}`);
      assert.equal(fight.nextPattern, tile.clearAt, 'the next pattern starts as it clears');
    }
  } finally {
    run.end('exit');
  }
});

test('Echo Hunllef: its death plays out over 7 ticks: death form, then the kill and the reward, then the lobby', () => {
  let completed = 0;
  const { player, run, fight, events } = echoRun('EchoKill', {
    complete: (event) => { completed++; event.queueReward([{ itemId: I.CORRUPTED_SCEPTRE, amount: 1 }]); },
  });
  run.startBossPhase();
  fight.nextAttack = Infinity;
  fight.npc.hitpoints = 0;
  ticks(1);
  assert.ok(fight.npc.animations.includes(echoIds().seqs.dying), 'the first part on the killing hit');
  // The engine's death delay (3 ticks) ends in the death hook.
  ticks(2);
  const event = { npc: fight.npc, npcId: fight.npc.getId(), killer: player, remains: null };
  hooks.npcDeathHandler(event);
  assert.equal(fight.npc.transform, echoIds().npcs.death);
  assert.ok(fight.npc.roles.includes('death'), 'dressed in the Echo death form');
  assert.ok(fight.npc.animations.includes(echoIds().seqs.dead));
  assert.deepEqual(event.remains, { ticks: 3 }, 'it stays 3 more ticks');
  assert.equal(completed, 0, 'not counted yet');
  ticks(1);
  assert.equal(run.stage, 'ended');
  assert.equal(completed, 1);
  assert.ok(player.messages.some((m) => m.startsWith('Corrupted challenge duration:')));
  assert.equal(events.filter((e) => e.name === 'gauntlet:timed' && e.payload.corrupted).length, 1, 'timed for the 4:30 league task');
  assert.ok(!player.messages.includes('Your reward awaits you in the nearby chest.'), 'said in the lobby');
  assert.notEqual(player.getLocation().getX(), 3032, 'still in the arena while the screen fades');
  const orange = fight.orange[0].npc, step = fight.orange[0].step;
  ticks(1);
  assert.equal(fight.orange[0]?.step, (step + 1) % 88, 'the orange tornadoes walk on through the fade');
  ticks(2);
  assert.equal(orange.removed, true, 'and go as the player leaves');
  assert.equal(player.getLocation().getX(), 3032, 'in the lobby');
  assert.ok(player.messages.includes('Your reward awaits you in the nearby chest.'));
  assert.equal(Rewards.waitingReward(player).echoDrops.length, 1);
  assert.equal(Run.runOf(player), null);
  assert.ok(events.filter((e) => e.name === 'echo-boss:completed').length === 1);
});

test('Echo Hunllef: logging out while the kill fades still finishes the leave', () => {
  const { player, run, fight } = echoRun('EchoKillLogout', { complete: (event) => event.queueReward([]) });
  run.startBossPhase();
  fight.npc.hitpoints = 0;
  ticks(1);
  hooks.npcDeathHandler({ npc: fight.npc, npcId: fight.npc.getId(), killer: player, remains: null });
  ticks(1);
  assert.equal(run.stage, 'ended');
  EchoRun.logout({ player });
  assert.equal(Run.runOf(player), null);
  assert.equal(player.getAttribute(EchoRun.ESCROW_ATTRIBUTE), null, 'originals back');
});

test('Echo Hunllef: dying in it ends the run and returns the originals', () => {
  const { player, run } = echoRun('EchoDeath');
  run.startBossPhase();
  for (const hook of hooks.death) hook({ player });
  assert.equal(Run.runOf(player), null);
  assert.ok(!player.messages.includes('Oh dear, you are dead!'), 'the death says it once, not the run');
  assert.equal(player.inventory.contains(I.CRYSTAL_DAGGER_PERFECTED_), false, 'the kit is gone');
});

test('Echo Hunllef restores exact original slots and metadata on every exit', () => {
  const Echo=EchoRun;
  for(const reason of ['exit','death','logout','left','completed']) {
    const api=bindHooks(),player=fakePlayer(`Echo${reason}`),events=[];
    player.inventory.slots[3]={id:995,amount:123,meta:{owner:'original'}};
    player.equipment.slots[3]={id:1277,amount:1,meta:{charge:7}};
    const originalInventory=Echo.snapshot(player.inventory),originalEquipment=Echo.snapshot(player.equipment);
    api.emitCustomEvent=(name,event)=>{
      events.push(name);
      if(name==='echo-boss:configure') {event.configured=true;event.npc.hitpoints=1100;event.npc.getMaxHitpoints=()=>1100;}
      if(name==='echo-boss:completed'){event.queueReward([{itemId:I.CORRUPTED_SCEPTRE,amount:1}]);messagesBeforeCompleted=[...player.messages];}
    };
    let messagesBeforeCompleted=null;
    const run=Run.startRun(player,{corrupted:true,random:seeded(91),echo:{token:'fixture-token'}});
    assert.ok(player.getAttribute(Echo.ESCROW_ATTRIBUTE),'original gear saved before fade/kit');
    ticks(3);run.startBossPhase();
    run.end(reason);ticks(4);
    assert.deepEqual(Echo.snapshot(player.inventory),originalInventory);
    assert.deepEqual(Echo.snapshot(player.equipment),originalEquipment);
    assert.equal(player.getAttribute(Echo.ESCROW_ATTRIBUTE),null);assert.equal(Run.runOf(player),null);
    assert.equal(run.map.isDestroyed(),true);
    run.end(reason);assert.equal(events.filter(event=>event==='echo-boss:completed').length,reason==='completed'?1:0);
    if(reason==='completed'){
      assert.equal(Rewards.waitingReward(player).echoDrops.length,1);
      // Live: the Corrupted times before the Echo kill count, no Corrupted completion count.
      assert.ok(messagesBeforeCompleted.some(m=>/^Corrupted challenge duration: <col=ff0000>.+<\/col> \(new personal best\)\.$/.test(m)),'duration, a shared Corrupted best');
      assert.ok(messagesBeforeCompleted.some(m=>m.startsWith('Preparation time: <col=ff0000>')));
      assert.equal(player.messages.some(m=>m.includes('completion count is')),false,'not a Corrupted completion');
      assert.ok(Run.statsOf(player).bestTicks.corrupted>0,'the Corrupted personal best is recorded');
      assert.equal(Run.statsOf(player).completions.corrupted,0);
    }
  }
});

test('Echo Hunllef recovery survives save-shaped metadata and malformed escrow never deletes carried items', () => {
  bindHooks();const Echo=require('../plugins/minigames/gauntlet/Echo.Gauntlet'),player=fakePlayer('EchoRecovery');
  player.inventory.slots[7]={id:995,amount:44,meta:{identity:'saved'}};
  const inventory=Echo.snapshot(player.inventory),equipment=Echo.snapshot(player.equipment);
  player.setAttribute(Echo.ESCROW_ATTRIBUTE,JSON.parse(JSON.stringify({version:1,inventory,equipment})));
  Echo.giveKit(player);assert.equal(Echo.recover(player),true);assert.deepEqual(Echo.snapshot(player.inventory),inventory);
  player.setAttribute(Echo.ESCROW_ATTRIBUTE,{version:1,inventory:[{id:-2,amount:0}],equipment});
  assert.equal(Echo.recover(player),true);assert.deepEqual(Echo.snapshot(player.inventory),inventory);
  assert.ok(player.getAttribute(Echo.ESCROW_ATTRIBUTE),'invalid data retained for manual recovery');
});

test('Echo Hunllef logout during entry fade restores originals before any temporary kit is given', () => {
  bindHooks();const Echo=require('../plugins/minigames/gauntlet/Echo.Gauntlet'),player=fakePlayer('EchoFadeLogout');
  player.inventory.slots[4]={id:995,amount:9};const before=Echo.snapshot(player.inventory);
  const run=Run.startRun(player,{corrupted:true,random:seeded(19),echo:{token:'fade-token'}});
  Echo.logout({player});ticks(3);
  assert.equal(run.stage,'ended');assert.equal(Run.runOf(player),null);assert.deepEqual(Echo.snapshot(player.inventory),before);
});

test('Echo Hunllef chest preserves normal corrupted rewards and saved uniques without another orb roll', () => {
  bindHooks();const player=fakePlayer('EchoChest'),seen=[];
  hooks.ground=[];
  Shared.api().emitCustomEvent=(name,event)=>{if(name==='npc-drops:roll')seen.push(event.source)};
  Rewards.setReward(player,'corrupted','completed',[{itemId:I.CORRUPTED_SCEPTRE,amount:1}]);
  const persisted=JSON.parse(JSON.stringify(Rewards.waitingReward(player)));player.setAttribute(Rewards.ATTR_REWARD,persisted);
  Rewards.openChest(player,seeded(3)); TaskManager.process(); // the loot a tick after the open
  assert.ok(player.inventory.contains(I.CORRUPTED_SCEPTRE)||hooks.ground.includes(I.CORRUPTED_SCEPTRE));
  assert.equal(player.inventory.contains(Rewards.ID.CRYSTAL_SHARD),true);assert.deepEqual(seen,[undefined]);
  assert.equal(Rewards.waitingReward(player),null);Rewards.openChest(player); TaskManager.process(); // the loot a tick after the open
  assert.equal(seen.length,1);
});

test('Gauntlet entry stores a real player\'s carried slots instead of requiring the bank (#6708)', t => {
  const errors = [], player = questEntrant(t, 'carried-gauntlet', true, errors);
  Shared.bind(nativeApi);
  player.getInventory().setItem(7, new (Shared.core().Item)(995, 120, { original: ['coins'] }));
  player.getEquipment().setItem(3, new (Shared.core().Item)(1277, 1, { original: 'sword' }));
  assert.equal(nativeEntrance(player, 1), true);
  assert.ok(Run.runOf(player), 'the production lobby accepts carried inventory and equipment');
});

const EquipmentStore = require('../plugins/minigames/gauntlet/Equipment.Gauntlet');
const drainWrites = () => new Promise(resolve => setImmediate(resolve));
function pendingPersistence(t) {
  const constants = Shared.core().GameConstants, original = constants.PLAYER_PERSISTENCE;
  const writes = [], barriers = [];
  constants.PLAYER_PERSISTENCE = {
    save(player) { writes.push({ inventory: EquipmentStore.snapshot(player.getInventory()), equipment: EquipmentStore.snapshot(player.getEquipment()),
      escrow: JSON.parse(JSON.stringify(player.getAttribute(EquipmentStore.ESCROW_ATTRIBUTE) ?? null)),
      reward: JSON.parse(JSON.stringify(Rewards.waitingReward(player) ?? null)) }); },
    flush() { return new Promise((resolve, reject) => barriers.push({ resolve, reject })); },
  };
  t.after(() => { constants.PLAYER_PERSISTENCE = original; });
  return { writes, barriers };
}
function originals(player) {
  return { inventory: EquipmentStore.snapshot(player.getInventory()), equipment: EquipmentStore.snapshot(player.getEquipment()) };
}

test('normal and corrupted Gauntlet return exact original slots and nested metadata on every exit', () => {
  for (const corrupted of [false, true]) for (const reason of ['exit', 'death', 'logout', 'left', 'completed']) {
    bindHooks();
    const p = fakePlayer(`Stored${corrupted}${reason}`);
    p.inventory.slots[26] = { id: 995, amount: 54321, meta: { nested: { original: ['coins'] } } };
    p.equipment.slots[3] = { id: 1277, amount: 1, meta: { original: 9 } };
    const before = originals(p);
    const run = Run.startRun(p, { corrupted, random: seeded(8) });
    ticks(3);
    assert.equal(p.inventory.contains(995), false);
    assert.equal(p.equipment.contains(1277), false);
    assert.equal(p.getAttribute(EquipmentStore.ESCROW_ATTRIBUTE).stored, true);
    run.end(reason, { fade: false });
    assert.deepEqual(originals(p), before);
    assert.equal(p.getAttribute(EquipmentStore.ESCROW_ATTRIBUTE), null);
    assert.equal(p.storageLocked, false);
    assert.equal(run.map.isDestroyed(), true);
    run.end(reason);
    assert.deepEqual(originals(p), before, 'a second end never duplicates or clears originals');
  }
});

test('entry and recovery await durable writes; originals and completion reward share the terminal snapshot', async t => {
  bindHooks();
  const p = fakePlayer('DurableGauntlet'); p.inventory.slots[7] = { id: 995, amount: 17, meta: { nested: [1] } };
  const before = originals(p), io = pendingPersistence(t);
  const run = Run.startRun(p, { random: seeded(9) });
  assert.equal(run.stage, 'entering');
  assert.equal(p.storageLocked, true);
  assert.deepEqual(originals(p), before, 'save queued, original containers untouched');
  ticks(4);
  assert.deepEqual(originals(p), before, 'ticking alone cannot pass the write barrier');
  io.barriers.shift().resolve(); await drainWrites(); ticks(3);
  assert.equal(run.stage, 'prep');
  assert.equal(p.storageLocked, false);
  assert.equal(p.inventory.contains(995), false);
  run.end('completed', { fade: false });
  assert.deepEqual(originals(p), before);
  assert.equal(p.storageLocked, true, 'restored items remain unavailable while their save is pending');
  assert.equal(EquipmentStore.has(p), true);
  const final = io.writes.at(-1);
  assert.deepEqual(final.inventory, before.inventory);
  assert.equal(final.escrow, null);
  assert.ok(final.reward, 'pending completion reward is included in the same durable snapshot');
  io.barriers.shift().resolve(); await drainWrites();
  assert.equal(p.storageLocked, false);
  assert.equal(EquipmentStore.has(p), false);
});

test('reordering items during the entry write aborts without restoring an older snapshot', async t => {
  bindHooks();
  const p = fakePlayer('ChangedEntry'); p.inventory.slots[3] = { id: 995, amount: 8 };
  const io = pendingPersistence(t), warnings = [];
  t.mock.method(console, 'warn', (...args) => warnings.push(args));
  const run = Run.startRun(p, { random: seeded(10) });
  p.inventory.slots[8] = p.inventory.slots[3]; p.inventory.slots[3] = null;
  io.barriers.shift().resolve(); await drainWrites(); ticks(3);
  assert.equal(run.stage, 'ended');
  assert.equal(p.inventory.slots[8].amount, 8);
  assert.equal(p.inventory.slots[3], null, 'the pre-clear recovery keeps the actual current containers');
  assert.equal(p.storageLocked, true);
  io.barriers.shift().resolve(); await drainWrites();
  assert.equal(p.storageLocked, false);
  assert.equal(p.inventory.getAmount(995), 8);
  assert.equal(warnings.length, 1);
});

test('failed entry/restore writes keep recovery protected and failed old-session callbacks never enqueue another save', async t => {
  bindHooks();
  const warnings = []; t.mock.method(console, 'warn', (...args) => warnings.push(args));
  const p = fakePlayer('FailedEntry'); p.inventory.slots[2] = { id: 995, amount: 12 };
  const before = originals(p), io = pendingPersistence(t);
  const run = Run.startRun(p, { random: seeded(10) });
  io.barriers.shift().reject(new Error('write failed')); await drainWrites();
  assert.equal(run.stage, 'ended'); assert.deepEqual(originals(p), before);
  io.barriers.shift().reject(new Error('recovery write also failed')); await drainWrites();
  assert.equal(p.storageLocked, true); assert.equal(EquipmentStore.has(p), true);
  EquipmentStore.recover(p);
  io.barriers.shift().resolve(); await drainWrites();
  assert.deepEqual(originals(p), before); assert.equal(p.storageLocked, false);

  const old = fakePlayer('RemovedEntry'); old.inventory.slots[4] = { id: 995, amount: 99 };
  old.isRegistered = () => true;
  const removed = Run.startRun(old, { random: seeded(11) });
  old.isRegistered = () => false;
  const count = io.writes.length;
  io.barriers.shift().reject(new Error('old-session failure')); await drainWrites();
  assert.equal(io.writes.length, count, 'removed old player never writes over a later login');
  assert.equal(removed.map.isDestroyed(), true); assert.equal(Run.runOf(old), null);
  assert.equal(old.inventory.getAmount(995), 99);
});

test('disconnect during either entry or exit fade restores originals once and cannot run a late kit replacement', () => {
  for (const exit of [false, true]) {
    bindHooks(); const p = fakePlayer(`Fade${exit}`);
    p.inventory.slots[5] = { id: 995, amount: 40 }; const before = originals(p);
    const run = Run.startRun(p, { random: seeded(4) });
    if (exit) { ticks(3); run.end('exit'); assert.equal(Run.runOf(p), run); }
    assert.equal(p.storageLocked, true);
    for (const handler of hooks.disconnect) handler({ player: p });
    assert.equal(Run.runOf(p), null);
    assert.deepEqual(originals(p), before);
    ticks(4);
    assert.deepEqual(originals(p), before);
    assert.equal(p.storageLocked, false);
  }
});

test('save-shaped stored and legacy Echo equipment recover; malformed rows never discard current items', () => {
  bindHooks(); const p = fakePlayer('SavedEquipment');
  p.inventory.slots[21] = { id: 995, amount: 22, meta: { tree: { a: [2] } } };
  const before = originals(p);
  const record = JSON.parse(JSON.stringify({ version: 1, stored: true, ...before }));
  p.inventory.resetItems(); p.inventory.adds(I.CRYSTAL_AXE_3);
  p.setAttribute(EquipmentStore.ESCROW_ATTRIBUTE, record);
  EquipmentStore.recover(p); assert.deepEqual(originals(p), before);
  p.setAttribute(EquipmentStore.LEGACY_ECHO_ATTRIBUTE, { version: 1, ...before });
  p.inventory.resetItems(); EquipmentStore.recover(p); assert.deepEqual(originals(p), before);
  for (const invalid of [false, 0, '', { id: 995, amount: 0 }, { id: 9999999, amount: 1 }]) {
    const broken = JSON.parse(JSON.stringify(record)); broken.inventory[1] = invalid;
    p.setAttribute(EquipmentStore.ESCROW_ATTRIBUTE, broken);
    assert.equal(EquipmentStore.recover(p), true);
    assert.deepEqual(originals(p), before);
    assert.equal(p.getAttribute(EquipmentStore.ESCROW_ATTRIBUTE), broken);
    assert.equal(p.storageLocked, true);
  }
  p.setAttribute(EquipmentStore.ESCROW_ATTRIBUTE, record); EquipmentStore.recover(p);
});

test('native queued bank, worn, drag and trade packets cannot transfer stored items; a legacy reorder safely cancels entry', async t => {
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { ClientConnection } = require('../dist/net/NetworkBuilder');
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel), p = new Player(session), connection = new ClientConnection(channel);
  connection.player = p; session.setPlayer(p);
  p.setIndex(1700); p.setUsername('native-gauntlet'); p.setRegistered(true);
  songQuest.setStage(p, songQuest.completionValue);
  p.setAttribute(Lobby.ATTR_SPOKEN_TO_BRYN, true);
  p.setAttribute(Run.ATTR_STATS, { completions: { regular: 1, corrupted: 0 } });
  p.setLocation(new Location(3032, 6127, 1)); p.needsPlacement = false;
  p.getInventory().setItem(7, new (Shared.core().Item)(995, 120, { original: ['coins'] }));
  p.getEquipment().setItem(3, new (Shared.core().Item)(1277, 1, { original: 'sword' }));
  Shared.bind(nativeApi); Run.sendCompletionVarp(p);
  t.after(() => { Run.runOf(p)?.end('logout', { fade: false }); TaskManager.cancelTasks(p); p.setRegistered(false); });
  const io = pendingPersistence(t), before = originals(p), warnings = [];
  t.mock.method(console, 'warn', (...args) => warnings.push(args));
  const loc = Shared.core().MapObjects.get(37340, new Location(3032, 6128, 1), null);
  assert.ok(loc, 'the actual entrance multiloc is in the cache map');
  assert.equal(ObjectDefinition.forPlayer(loc.getId(), p).id, 36084);
  await connection.dispatch([{ type: 'object_option', id: 36084, x: 3032, y: 6128, clickType: 1 }]);
  connection.processTurnPackets();
  for (let i = 0; i < 12 && !Run.runOf(p); i++) {
    TaskManager.process(); const mq = p.getMovementQueue(); mq.beginCycle(); if (mq.hasPendingWork()) mq.process();
    TaskManager.processWalkTo(p.getIndex());
  }
  const run = Run.runOf(p); assert.ok(run, 'actual ClientConnection -> object packet -> route -> lobby entry');
  assert.equal(p.getCombat().isHeldStall(), true);
  assert.equal(Shared.core().Bank.isOpen(p), false);
  await connection.dispatch([
    { type: 'bank_deposit_inventory' }, { type: 'bank_deposit_equipment' },
    { type: 'bank_move', from: 0, to: 1, mode: 'swap' },
    { type: 'widget_action', groupId: 387, childId: 15, widgetId: (387 << 16) | 15, slot: 3, itemId: 1277, buttonNum: 1 },
    { type: 'widget_drag', sourceWidgetId: 3214, sourceSlot: 7, targetWidgetId: 3214, targetSlot: 8 },
    { type: 'trade_action', action: 'offer', itemId: 995, quantity: 120, slot: 7 },
    { type: 'inventory_action', widgetId: 149 << 16, slot: 7, itemId: 995, option: 'Drop', optionIndex: 5 },
  ]);
  connection.processTurnPackets();
  assert.deepEqual(originals(p), before, 'stale transfer packets move neither original container');
  assert.equal(p.getBanks().some(bank => bank && (bank.getAmount(995) || bank.getAmount(1277))), false);
  await connection.dispatch([{ type: 'inventory_move', widgetId: 3214, from: 7, to: 8 }]); connection.processTurnPackets();
  assert.equal(p.getInventory().getItems()[8].getAmount(), 120, 'legacy inventory reorder changes slots only');
  io.barriers.shift().resolve(); await drainWrites(); ticks(3);
  assert.equal(run.stage, 'ended', 'entry revalidation catches the changed container');
  assert.equal(p.getInventory().getItems()[8].getAmount(), 120);
  assert.equal(p.getInventory().getItems()[7].getId(), -1, 'recovery does not re-create the old slot');
  await connection.dispatch([{ type: 'inventory_move', widgetId: 3214, from: 8, to: 9 }]); connection.processTurnPackets();
  io.barriers.shift().resolve(); await drainWrites();
  assert.equal(p.getCombat().isHeldStall(), true, 'a recovery-time reorder waits for its own save');
  assert.equal(io.writes.at(-1).inventory[9].amount, 120);
  io.barriers.shift().resolve(); await drainWrites();
  assert.equal(p.getCombat().isHeldStall(), false);
  assert.equal(p.getInventory().getAmount(995), 120);
  assert.equal(warnings.length, 1);
});

test('pre-snapshot entry errors preserve carried items and release the allocated map without a transfer lock', t => {
  bindHooks(); const p = fakePlayer('PreSnapshotFailure'); p.inventory.slots[3] = { id: 995, amount: 33 };
  p.getStatus = () => Shared.core().PlayerStatus.TRADING;
  const before = originals(p);
  assert.throws(() => Run.startRun(p, { random: seeded(3) }), /Finish trading/);
  assert.deepEqual(originals(p), before);
  assert.equal(Run.runOf(p), null);
  assert.equal(EquipmentStore.has(p), false);
  assert.equal(p.storageLocked === true, false);
});

test('real JSON writes preserve original gear and the recovery record across a fresh backend and player', async t => {
  const plugin = require('../plugins/persistence/JsonPlayerPersistence.plugin');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gauntlet-equipment-'));
  const oldDirectory = plugin.JsonPlayerPersistence.SAVE_DIRECTORY, oldPersistence = Shared.core().GameConstants.PLAYER_PERSISTENCE;
  const p = questEntrant(t, 'stored-json', true, []);
  Shared.bind(nativeApi);
  p.getInventory().setItem(23, new (Shared.core().Item)(995, 91, { charged: { bits: [1, 2] } }));
  p.getEquipment().setItem(3, new (Shared.core().Item)(1277, 1, { original: 'sword' }));
  const before = originals(p);
  try {
    plugin.JsonPlayerPersistence.SAVE_DIRECTORY = directory;
    plugin.register({ getSkillManager: () => Shared.core().SkillManager, setPlayerPersistence: backend => { Shared.core().GameConstants.PLAYER_PERSISTENCE = backend; }, log() {} });
    const persistence = Shared.core().GameConstants.PLAYER_PERSISTENCE;
    const run = Run.startRun(p, { random: seeded(18) });
    await persistence.flush(); await drainWrites();
    const pendingSave = new plugin.JsonPlayerPersistence().load(p.getUsername());
    assert.equal(pendingSave.attributes[EquipmentStore.ESCROW_ATTRIBUTE].stored, false);
    ticks(3);
    assert.equal(p.getAttribute(EquipmentStore.ESCROW_ATTRIBUTE).stored, true);
    assert.equal(p.getInventory().contains(995), false);
    persistence.save(p, 'gauntlet-mid-run'); await persistence.flush();
    TaskManager.cancelTasks(p); Run.forgetRun(run); run.map.destroy(); p.setRegistered(false); // An interrupted process cannot finish its old fade or write again.
    const freshBackend = new plugin.JsonPlayerPersistence(), saved = freshBackend.load(p.getUsername());
    assert.equal(EquipmentStore.ESCROW_ATTRIBUTE in saved.attributes, false, 'a save made in a run holds the original gear itself');
    const whole = new Player(null); saved.applyToPlayer(whole); assert.deepEqual(originals(whole), before);
    // A save from before that holds the kit, with the original gear in its recovery record.
    saved.setInventory(p.getInventory().getCopiedItems()); saved.setEquipment(p.getEquipment().getCopiedItems());
    saved.attributes[EquipmentStore.ESCROW_ATTRIBUTE] = JSON.parse(JSON.stringify(p.getAttribute(EquipmentStore.ESCROW_ATTRIBUTE)));
    const fresh = new Player(null); fresh.setUsername(p.getUsername()); saved.applyToPlayer(fresh);
    const sender = new Proxy({}, { get: () => () => sender }); fresh.getPacketSender = () => sender;
    const refreshedWeapons = [], assign = Shared.core().WeaponInterfaceManager.assign;
    t.mock.method(Shared.core().WeaponInterfaceManager, 'assign', player => {
      if (player === fresh) refreshedWeapons.push(player.getEquipment().getItems()[3].getId());
      return assign(player);
    });
    EquipmentStore.recover(fresh);
    await persistence.flush(); await drainWrites();
    assert.deepEqual(originals(fresh), before);
    assert.deepEqual(refreshedWeapons, [1277], 'combat interface refresh sees the restored sword, never the temporary kit');
    assert.equal(fresh.getBonusManager().attackBonus[0], Shared.core().ItemDefinition.forId(1277).getBonuses()[0]);
    assert.equal(fresh.getCombat().isHeldStall(), false);
    const committed = new plugin.JsonPlayerPersistence().load(p.getUsername());
    assert.equal(committed.attributes[EquipmentStore.ESCROW_ATTRIBUTE] ?? null, null);
    const final = new Player(null); committed.applyToPlayer(final); assert.deepEqual(originals(final), before);
    await persistence.flush(); await drainWrites();
  } finally {
    Shared.core().GameConstants.PLAYER_PERSISTENCE = oldPersistence;
    plugin.JsonPlayerPersistence.SAVE_DIRECTORY = oldDirectory;
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('native Gauntlet kit retains the selected carried flask, activates it without consuming it, and restores the original on exit', async t => {
  const { PlayerSession } = require('../dist/net/PlayerSession'), { ClientConnection } = require('../dist/net/NetworkBuilder');
  const core = PluginManager.getCoreApi(), channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel), p = new Player(session), connection = new ClientConnection(channel);
  session.setPlayer(p); connection.player = p;
  p.setUsername('nativeflask'); p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername())); p.setProfile('league');
  p.setAttribute('bot-skip-persistence', true); p.setAttribute('league:relics', { 7: 3 });
  p.setAttribute(Lobby.ATTR_SPOKEN_TO_BRYN, true); songQuest.setStage(p, songQuest.completionValue);
  p.setLocation(new Location(3032, 6127, 1));
  Shared.bind(nativeApi);
  nativeApi.onCustomEvent('league:profile', request => { if (request.player === p) request.league = 6; });
  require('../plugins/modes/leaguerelics/Common.LeagueRelics').init(nativeApi);
  require('../plugins/modes/leaguerelics/FlaskOfFervour.LeagueRelics')(nativeApi);
  const key = require('../plugins/modes/leaguerelics/FlaskOfFervour.LeagueRelics').READY_AT_ATTRIBUTE;
  p.setAttribute(key, Date.now() + 180000);
  const flask = I.FLASK_OF_FERVOUR;
  p.getInventory().setItem(20, new core.Item(flask, 1, { original: { tag: ['carried'] } }));
  p.getInventory().setItem(25, new core.Item(995, 314)); const before = originals(p);
  assert.equal(core.World.getPlayers().add(p), true);
  t.after(() => { Run.runOf(p)?.end('logout', { fade: false }); core.World.getPlayers().remove(p); TaskManager.cancelTasks(p); });
  for (let i = 0; i < 4 && p.isNeedsPlacement(); i++) core.World.process();
  assert.equal(p.isNeedsPlacement(), false);
  await connection.dispatch([{ type: 'object_option', id: 36083, x: 3032, y: 6128, clickType: 1 }]); connection.processTurnPackets();
  for (let i = 0; i < 12 && !Run.runInside(p); i++) core.World.process();
  const run = Run.runInside(p); assert.ok(run, 'ordinary routed entrance reached the real instance');
  assert.equal(p.getInventory().getAmount(flask), 1);
  assert.equal(p.getInventory().contains(995), false);
  assert.equal(p.getAttribute(key), 0, 'entry resets the carried selected flask cooldown');
  const slot = p.getInventory().getItems().findIndex(item => item?.getId() === flask);
  await connection.dispatch([{ type: 'inventory_action', widgetId: 149 << 16, slot, itemId: flask, option: 'Activate', optionIndex: 1 }]); connection.processTurnPackets();
  assert.ok(p.getAttribute(key) > Date.now(), 'the production item action activated the flask');
  assert.equal(p.getInventory().getAmount(flask), 1, 'activation never changes to the unobtainable empty variant');
  run.end('exit', { fade: false });
  assert.deepEqual(originals(p), before);
  assert.equal(p.getInventory().getAmount(flask), 1);
});

for (const [label, league, picks, module, option, itemId] of [
  ['the Minion whistle (Leagues VI)', 6, { 7: 2 }, 'Minion', 'Blow', () => I.MINION_WHISTLE],
  ['the Guardian horn (Leagues V)', 5, { 7: 2 }, 'Guardian', 'Summon', () => 50001],
  ["the Sage's axe (Leagues VI Executioner)", 6, { 7: 1 }, 'Executioner', null, () => I.SAGES_AXE],
]) test(`native Gauntlet kit keeps ${label}${option ? ', and summons inside the instance' : ''}`, async t => {
  const { PlayerSession } = require('../dist/net/PlayerSession'), { ClientConnection } = require('../dist/net/NetworkBuilder');
  const core = PluginManager.getCoreApi(), channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel), p = new Player(session), connection = new ClientConnection(channel);
  session.setPlayer(p); connection.player = p;
  const name = `kit${module.toLowerCase().slice(0, 8)}`;
  p.setUsername(name); p.setLongUsername(core.Misc.stringToLongBigInt(name)); p.setProfile('league');
  p.setAttribute('bot-skip-persistence', true); p.setAttribute('league:relics', picks);
  p.setAttribute(Lobby.ATTR_SPOKEN_TO_BRYN, true); songQuest.setStage(p, songQuest.completionValue);
  p.setLocation(new Location(3032, 6127, 1));
  Shared.bind(nativeApi);
  nativeApi.onCustomEvent('league:profile', request => { if (request.player === p) request.league = league; });
  require('../plugins/modes/leaguerelics/Common.LeagueRelics').init(nativeApi);
  require(`../plugins/modes/leaguerelics/${module}.LeagueRelics`)(nativeApi);
  // The Guardian horn is a custom item, named by data/definitions/custom-items.json.
  require('../dist/game/cache/CacheDefinitions').CacheDefinitions.registerCustomItems(require('../data/definitions/custom-items.json'));
  core.ItemDefinition.registerCustom(50001, -1, {});
  const item = itemId();
  p.getInventory().setItem(20, new core.Item(item, 1)); const before = originals(p);
  assert.equal(core.World.getPlayers().add(p), true);
  t.after(() => { Run.runOf(p)?.end('logout', { fade: false }); core.World.getPlayers().remove(p); TaskManager.cancelTasks(p); });
  for (let i = 0; i < 4 && p.isNeedsPlacement(); i++) core.World.process();
  await connection.dispatch([{ type: 'object_option', id: 36083, x: 3032, y: 6128, clickType: 1 }]); connection.processTurnPackets();
  for (let i = 0; i < 12 && !Run.runInside(p); i++) core.World.process();
  const run = Run.runInside(p); assert.ok(run);
  assert.equal(p.getInventory().getAmount(item), 1);
  if (option) {
    const area = p.getPrivateArea(); assert.ok(area);
    const slot = p.getInventory().getItems().findIndex(entry => entry?.getId() === item);
    await connection.dispatch([{ type: 'inventory_action', widgetId: 149 << 16, slot, itemId: item, option, optionIndex: 1 }]); connection.processTurnPackets();
    core.World.process();
    const followers = [...core.World.getNpcs()].filter(npc => npc?.getOwner?.() === p && npc.isPet());
    assert.equal(followers.length, 1);
    assert.equal(followers[0].getPrivateArea(), area);
  }
  run.end('exit', { fade: false });
  assert.deepEqual(originals(p), before);
});

test('Gauntlet gear command cannot replace original items during entry or recovery waits', async t => {
  const commands = {}, api = bindHooks();
  require('../plugins/minigames/gauntlet/Commands.Gauntlet')({ ...api, registerCommand: (name, fn) => { commands[name] = fn; } });
  const p = fakePlayer('PendingGearCommand'); p.inventory.slots[1] = { id: 995, amount: 45 };
  const before = originals(p), io = pendingPersistence(t);
  const run = Run.startRun(p, { random: seeded(6) });
  commands.gauntletgear({ player: p, parts: ['gauntletgear'] });
  commands.gauntletboss({ player: p });
  commands.gauntlettime({ player: p, parts: ['gauntlettime', '1'] });
  assert.equal(run.stage, 'entering');
  assert.equal(p.storageLocked, true);
  assert.deepEqual(originals(p), before);
  io.barriers.shift().resolve(); await drainWrites(); ticks(3);
  run.end('exit', { fade: false });
  commands.gauntletgear({ player: p, parts: ['gauntletgear'] });
  assert.deepEqual(originals(p), before);
  io.barriers.shift().resolve(); await drainWrites();
});
