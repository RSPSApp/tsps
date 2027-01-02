// Run after `yarn build`: node --test tests/tombs-of-amascut.test.cjs
const assert = require('node:assert/strict');
const { test } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { NpcDefinition } = require('../dist/game/definition/NpcDefinition');
const { NpcIdentifiers: Npcs } = require('../dist/util/NpcIdentifiers');

const NOTED_DUNG = () => {
  const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');
  return { id: I.FOSSILISED_DUNG, noted: true };
};

test("Tombs of Amascut NPCs don't block or die with the player's animations", () => {
  CachePipeline.initialize();
  new NpcDefinitionLoader().load();
  const anims = (id) => [NpcDefinition.forId(id).getDefenceAnim(), NpcDefinition.forId(id).getDeathAnim()];
  // Without their own, they fell back to the player's block (424) and death (836).
  assert.deepEqual(anims(Npcs.ZEBAK_2), [-1, 9634], 'NPC_ZEBAK01_DEATH; Zebak has no block animation');
  assert.deepEqual(anims(Npcs.KEPHRI), [-1, 9582], 'NPC_KEPHRI_DEATH');
  assert.deepEqual(anims(Npcs.BABOON_BRAWLER), [-1, 9755], 'NPC_MANDRILL_DESPAWN02');
  assert.deepEqual(anims(Npcs.SOLDIER_SCARAB), [-1, 9590], 'NPC_SCARAB_DEATH');
  for (let id = 11689; id <= 11804; id++) {
    const definition = NpcDefinition.forId(id);
    if (!definition?.getName?.() || definition.getName() === 'null') continue;
    assert.notEqual(definition.getDefenceAnim(), 424, `${id} ${definition.getName()} blocks like a player`);
    assert.notEqual(definition.getDeathAnim(), 836, `${id} ${definition.getName()} dies like a player`);
  }
});

test('the chest follows the Wiki: unique and pet chances, and the unique weights by raid level', () => {
  const Rewards = require('../plugins/minigames/toa/Loot.TombsOfAmascut');
  // 1% per 10,500 - 20 x RL points, RL scaled at 310 (a third) and 430 (a sixth).
  assert.equal(Rewards.uniqueChancePercent(20000, 300).toFixed(2), (20000 / 4500).toFixed(2));
  assert.equal(Rewards.uniqueChancePercent(20000, 430).toFixed(4), (20000 / (10500 - 20 * 350)).toFixed(4));
  // The points are the party's: 64,000 is one raider's limit, so only the 55% stops three from having more.
  assert.equal(Rewards.uniqueChancePercent(90000, 300), 20, 'three raiders on 30,000 each');
  assert.equal(Rewards.uniqueChancePercent(177000, 300).toFixed(2), '39.33', 'three on the most each can have');
  assert.equal(Rewards.uniqueChancePercent(177000, 600), 55, 'at most 55%');
  // 1% per 350,000 - 700 x RL points, RL scaled at 400 and 550.
  assert.equal(Rewards.petChancePercent(35000, 0).toFixed(2), '0.10', '35,000 points at raid level 0');
  assert.equal(Rewards.petChancePercent(177000, 0).toFixed(3), '0.506', 'the party’s points, as for a unique');
});

test('each raider’s points raise the party’s chance of a unique and the pet, past what one raider can have', (t) => {
  toaApi();
  const Rewards = require('../plugins/minigames/toa/Loot.TombsOfAmascut');
  const roll = (size, value) => {
    const players = Array.from({ length: size }, (_, i) => playerStub(`sharer${size}${i}`));
    t.mock.method(Math, 'random', () => value);
    const result = Rewards.rollRaidLoot({
      players, raidLevel: 300, totalDeaths: 0, lootPoints: () => 59000, pathLevels: [0, 0, 0, 0], settings: { isActive: () => false },
    });
    Math.random.mock.restore();
    return result;
  };
  // 59,000 each at raid level 300: 13.1% alone, 39.3% for three (14.2% with one raider's limit on their sum).
  assert.equal(roll(1, 0.3).uniqueWinner, null);
  assert.ok(roll(3, 0.3).uniqueWinner, 'a roll of 30%');
  // The pet: 1% per 140,000 points, so 0.42% alone and 1.26% for three (0.46% with that limit).
  assert.equal(roll(1, 0.01).petWinner, null);
  assert.ok(roll(3, 0.01).petWinner, 'a roll of 1%');
});

test('reward points: a 5,000 start, room points capped and added on completion, and the MVP bonus (Wiki)', () => {
  const { Raid } = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const a = { name: 'a' };
  const b = { name: 'b' };
  const room = { def: { key: 'CRONDIS_PUZZLE', puzzle: true, path: 'CRONDIS' } };
  const members = new Map([[a, { points: 5000, roomPoints: 0, roomScores: [], tallies: {} }], [b, { points: 5000, roomPoints: 0, roomScores: [], tallies: {} }]]);
  const raid = Object.assign(Object.create(Raid.prototype), {
    players: [a, b], members, totalTicks: -1, member: (player) => members.get(player), roomFor: () => room,
  });
  raid.addPoints(a, 25000);
  raid.addPoints(b, 1000);
  assert.equal(members.get(a).roomPoints, 20000, 'a room caps at 20,000');
  assert.equal(members.get(a).points, 5000, 'nothing counts until the room is completed');
  raid.completeRoomPoints(room);
  assert.equal(members.get(a).points, 5000 + 20000 + 400 + 300 * 2, 'room points, Crondis completion and the MVP bonus');
  assert.equal(members.get(b).points, 5000 + 1000 + 400);
  assert.equal(raid.lootPoints(a), 20000 + 400 + 600, 'the 5,000 start is taken off for the loot');
});

test('returning from a path lands on free Nexus floor, never inside its doorway', () => {
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  const { Location } = require('../dist/game/model/Location');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  CachePipeline.initialize();
  RegionManager.init();
  Shared.bind({ core: PluginManager.getCoreApi() });
  for (const path of Shared.PATHS) {
    for (let dx = 0; dx <= path.spread; dx++) {
      const tile = new Location(path.back.x + dx, path.back.y, 0);
      assert.ok(Shared.floorFree(null, tile), `${path.name}: (${tile.getX()}, ${tile.getY()}) is blocked`);
    }
  }
});

test('::toaskiptoreward can force a unique and the pet to one player', () => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const Rewards = require('../plugins/minigames/toa/Loot.TombsOfAmascut');
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
  const playerStub = () => {
    const attributes = new Map();
    const empty = { contains: () => false, getAmount: () => 0 };
    return {
      getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
      getInventory: () => empty, getEquipment: () => empty, getBank: () => empty, getBanks: () => [],
    };
  };
  const a = playerStub();
  const b = playerStub();
  // No points at all: without forcing, there would be no purple and no pet.
  const raid = {
    players: [a, b], raidLevel: 0, totalDeaths: 1, lootPoints: () => 0,
    settings: { isActive: () => false },
    forcedLoot: { player: b, unique: I.TUMEKENS_SHADOW_UNCHARGED_, pet: true },
  };
  const { uniqueWinner, uniqueId, petWinner } = Rewards.rollRaidLoot(raid);
  assert.equal(uniqueWinner, b);
  assert.equal(uniqueId, I.TUMEKENS_SHADOW_UNCHARGED_);
  assert.equal(petWinner, b);
  // Wiki: the unique waits in the sarcophagus; the finder's chest has no common rolls.
  const ids = Rewards.lootOf(b).map((entry) => entry.id);
  assert.equal(Rewards.sealedUnique(b), I.TUMEKENS_SHADOW_UNCHARGED_, 'the unique is sealed in the sarcophagus');
  assert.ok(!ids.includes(I.TUMEKENS_SHADOW_UNCHARGED_), 'not in the chest');
  assert.ok(!ids.includes(NOTED_DUNG().id), 'and no fossilised dung in its place');
  assert.ok(ids.includes(I.TUMEKENS_GUARDIAN), 'the pet is in the chest');
  assert.ok(Rewards.hasRewards(b));
  // Tertiaries (the thread, a jewel) may come too: they're rolled whatever the points.
  assert.partialDeepStrictEqual(Rewards.lootOf(a)[0], NOTED_DUNG(), 'unnoted in the chest, noted when taken (Wiki)');
  // Opening it (or the lobby chest) moves the unique to the front of the loot.
  assert.equal(Rewards.unsealUnique(b), I.TUMEKENS_SHADOW_UNCHARGED_);
  assert.equal(Rewards.lootOf(b)[0].id, I.TUMEKENS_SHADOW_UNCHARGED_);
  assert.equal(Rewards.sealedUnique(b), -1);
});

test('the collection log keeps the player\'s completions separate by mode', () => {
  const { collectionLogCount } = require('../plugins/minigames/toa/Raid.TombsOfAmascut');
  const attributes = new Map([['toa:completions', { entry: 2, normal: 3, expert: 4 }]]);
  const player = { getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value) };
  const request = { player, category: 'Tombs of Amascut' };
  collectionLogCount(request);
  assert.equal(request.count, 3, 'the primary label is Normal Mode');
  assert.deepEqual(request.extraCounts, [2, 4], 'Entry and Expert have their own labels');
  const other = { player, category: 'Chambers of Xeric' };
  collectionLogCount(other);
  assert.equal(other.count, undefined, 'only its own category');
});

test('the collection log gets the loot when it is claimed (as in OSRS), once; the pet winner rolls only the pet', () => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const Rewards = require('../plugins/minigames/toa/Loot.TombsOfAmascut');
  const events = [];
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: (name, event) => events.push({ name, ...event, drops: event.drops && [...event.drops] }) });
  const playerStub = () => {
    const attributes = new Map();
    const empty = { contains: () => false, getAmount: () => 0 };
    return {
      getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
      getInventory: () => empty, getEquipment: () => empty, getBank: () => empty, getBanks: () => [],
    };
  };
  const a = playerStub();
  const b = playerStub();
  Rewards.rollRaidLoot({
    players: [a, b], raidLevel: 0, totalDeaths: 1, lootPoints: () => 0,
    settings: { isActive: () => false },
    forcedLoot: { player: b, unique: I.TUMEKENS_SHADOW_UNCHARGED_, pet: true },
  });
  const logged = (player) => events.filter((e) => e.name === 'collection-log:obtain' && e.player === player).map((e) => e.itemId);
  assert.deepEqual(logged(a), [], 'nothing as the loot is rolled');
  assert.deepEqual(logged(b), []);
  const rolls = events.filter((e) => e.name === 'npc-drops:roll');
  assert.deepEqual(rolls.map((e) => [e.player, e.drops.map((d) => d.id)]), [[b, [I.TUMEKENS_GUARDIAN]]], 'only the pet is rolled');
  // Searching the sarcophagus (or opening a chest) opens the loot.
  // Also verifies opening loot before unsealing the unique still tracks the unique once unsealed.
  Rewards.logClaimed(b);
  Rewards.unsealUnique(b);
  Rewards.logClaimed(b);
  Rewards.logClaimed(a);
  assert.equal(logged(a)[0], NOTED_DUNG().id);
  assert.ok(logged(b).includes(I.TUMEKENS_SHADOW_UNCHARGED_), 'the shadow, once the sarcophagus is searched');
  const trackedB = events.filter((e) => e.name === 'loot-tracker:add-loc' && e.player === b);
  assert.ok(trackedB.every((e) => e.locId === 44825 && e.category === 3));
  assert.ok(trackedB.flatMap((e) => e.items.map(([id]) => id)).includes(I.TUMEKENS_SHADOW_UNCHARGED_), 'unique reaches Loot Tracker even when unsealed after initial open');
  const before = events.length;
  Rewards.logClaimed(b);
  assert.equal(events.length, before, 'reopening logs nothing again');
});

test('floor decorations block only with blockWalk 1, so the Scabaras pressure plates are walkable', () => {
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  const { GameObject } = require('../dist/game/entity/impl/object/GameObject');
  const { ObjectManager } = require('../dist/game/entity/impl/object/ObjectManager');
  const { PrivateArea } = require('../dist/game/model/areas/impl/PrivateArea');
  const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');
  const { Location } = require('../dist/game/model/Location');
  CachePipeline.initialize();
  RegionManager.init();
  const FLOOR_DECORATION = 0x40000;
  const area = new PrivateArea([]);
  // 45351 (a sum puzzle pressure plate) is interactive, but its blockWalk is 0.
  ObjectManager.register(new GameObject(45351, new Location(3541, 5285, 0), 22, 1, area), true);
  assert.equal(RegionManager.getClipping(3541, 5285, 0, area) & FLOOR_DECORATION, 0, 'a plate is walked on');
  // One with blockWalk 1 still blocks (154, Rocks).
  assert.equal(ObjectDefinition.forId(154).clipType, 1);
  ObjectManager.register(new GameObject(154, new Location(3542, 5285, 0), 22, 0, area), true);
  assert.equal(RegionManager.getClipping(3542, 5285, 0, area) & FLOOR_DECORATION, FLOOR_DECORATION);
});

test("boss drops (Wiki): the capture book for those without it, the trophy for the top damager", () => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const { Room } = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const core = PluginManager.getCoreApi();
  const dropped = [];
  const events = [];
  Shared.bind({
    core: { ...core, ItemOnGroundManager: { registerLocation: (player, item) => dropped.push([player.name, item.getId()]) } },
    emitCustomEvent: (name, event) => events.push({ name, ...event }),
  });
  const player = (name, { varbit = 0, banked = false } = {}) => {
    const none = { contains: () => false, getAmount: () => 0 };
    return {
      name,
      getPacketSender: () => ({ getVarbit: () => varbit }),
      getInventory: () => none, getEquipment: () => none,
      getBanks: () => [{ getAmount: () => (banked ? 1 : 0) }],
    };
  };
  const a = player('a');
  const b = player('b', { banked: true });
  const c = player('c', { varbit: 1 });
  const zebak = { __toaDamageBy: new Map([[a, 120], [b, 300], [c, 50]]) };
  const room = Object.assign(Object.create(Room.prototype), {
    def: { key: 'CRONDIS_BOSS', osmumten: { x: 3928, y: 5408, z: 0 } },
    roomPlayers: () => [a, b, c],
    lootSource: () => zebak,
    raid: { area: null },
  });
  Object.defineProperty(room, 'key', { value: 'CRONDIS_BOSS' });
  room.dropBossLoot();
  // Crondis' capture (27308) to a only (b banked it, c read it); the Fang (27219) to b, the top damager.
  assert.deepEqual(dropped, [['a', 27308], ['b', 27219]]);
  // Each drop is announced like live's: the untradeable line and the loot tracker's NPC entry.
  const lines = events.filter((event) => event.name === 'drops:received').map((event) => event.drops.map((drop) => drop.itemId));
  assert.deepEqual(lines, [[27308], [27219]]);
  assert.deepEqual(events.filter((event) => event.name === 'loot-tracker:add-npc')
    .map((event) => [event.npcId, ...event.items[0]]), [[11733, 27308, 1], [11733, 27219, 1]]);
  Shared.bind({ core });
});

test("the party panel's buttons follow the cache: Accept 36-43, Decline 44-51, invocations from 52", () => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Location } = require('../dist/game/model/Location');
  const Lobby = require('../plugins/minigames/toa/Lobby.TombsOfAmascut');
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  CachePipeline.initialize();
  const buttons = new Map();
  const noop = () => {};
  const api = new Proxy({ core: PluginManager.getCoreApi() }, {
    get: (target, key) => key in target ? target[key]
      : key === 'onInterfaceActionButton' ? (uid, handler) => buttons.set(uid, handler) : noop,
  });
  Lobby(api);
  const fakePlayer = (name) => {
    const attributes = new Map();
    const sender = new Proxy({}, { get: (_, key) => key === 'getVarbit' ? () => 0 : () => sender });
    return {
      name, messages: [],
      getUsername: () => name, getDisplayName: () => name,
      getAttribute: (key) => attributes.get(key),
      setAttribute: (key, value) => attributes.set(key, value),
      sendMessage(message) { this.messages.push(message); },
      getPacketSender: () => sender,
      getSkillManager: () => ({ getMaxLevel: () => 99, getCombatLevel: () => 126 }),
      getInterfaceId: () => -1,
      getLocation: () => new Location(3358, 9117, 0), // at the obelisk
    };
  };
  const click = buttons.get((774 << 16) | 1);
  const leader = fakePlayer('Leader');
  const party = Parties.createParty(leader);
  Parties.stateOf(leader).viewing = party;
  const first = fakePlayer('First');
  const second = fakePlayer('Second');
  party.apply(first);
  party.apply(second);

  click({ player: leader, slot: 36 });
  assert.deepEqual(party.players, [leader, first], 'Accept on the first applicant');
  click({ player: leader, slot: 44 });
  assert.deepEqual(party.applicants, [], 'Decline on the (new) first applicant');
  assert.ok(party.blocked.includes(second));

  click({ player: leader, slot: 52 });
  assert.equal(party.settings.isActive('TRY_AGAIN'), true, "the first invocation (enum 4664's first)");
  party.disband();
});

const IN_LOBBY = { x: 3358, y: 9117 };
const IN_NECROPOLIS = { x: 3357, y: 2713 };
const GROUP_TOLD = (leader) => `${leader} has made a Tombs of Amascut party for your group. Apply at the Grouping Obelisk and you'll be let straight in.`;

/**
 * The lobby's party board through its buttons, with Grouping's "grouping:" replies mocked from
 * `groups` (each a list of players, leader first; `online: false` members count but aren't sent).
 * `grouping` false leaves emitCustomEvent answering nothing, as without the Grouping plugin.
 */
function partyBoard(groups = [], { grouping = true, viewers } = {}) {
  const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Lobby = require('../plugins/minigames/toa/Lobby.TombsOfAmascut');
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  CachePipeline.initialize();
  const buttons = new Map();
  const objects = [];
  let cycle = 0;
  const startup = [];
  const closed = [];
  const prompts = new WeakMap();
  const emitted = [];
  const groupOf = (player) => groups.find((group) => group.includes(player));
  const emitCustomEvent = (name, request) => {
    emitted.push([name, { ...request }]);
    if (!grouping) return;
    const group = groupOf(request.player);
    if (name === 'grouping:same-group') {
      request.same = !!group && group.includes(request.other);
    } else if (name === 'grouping:members' && !group) {
      Object.assign(request, { groupId: 0, leader: null, isLeader: false, members: [request.player], size: 1, max: request.maxSize, fits: true });
    } else if (name === 'grouping:members') {
      const fits = group.length <= request.maxSize;
      Object.assign(request, {
        groupId: 1, leader: group[0], isLeader: group[0] === request.player,
        members: group.filter((member) => member.online !== false), size: group.length, max: request.maxSize, fits,
      });
      if (!fits) request.message = `Your group has ${group.length} players; ${request.activity} takes at most ${request.maxSize}.`;
    }
  };
  const noop = () => {};
  const core = { ...PluginManager.getCoreApi() };
  if (viewers) {
    core.World = { getPlayers: () => viewers, getProcessCycle: () => cycle };
    for (const player of viewers) {
      player.closeBoardInterface = (interfaceId) => closed.forEach((handler) => handler({ player, interfaceId }));
    }
  }
  const api = new Proxy({
    core,
    emitCustomEvent,
    onObjectInteraction: (handler) => objects.push(handler),
    onInterfaceActionButton: (uid, handler) => buttons.set(uid, handler),
    onServerStartup: (handler) => startup.push(handler),
    onCustomEvent: (name, handler) => {
      if (name === 'interface:closed') closed.push(handler);
    },
    sendMultiChatboxPrompt: (player, title, ...pairs) => {
      prompts.set(player, {
        texts: pairs.filter((_, i) => i % 2 === 0),
        callbacks: pairs.filter((_, i) => i % 2 === 1),
      });
      return MultiChatboxPrompt.showPrompt('TombsOfAmascut', player, title, pairs);
    },
  }, { get: (target, key) => target[key] ?? noop });
  Lobby(api);
  const overview = buttons.get((772 << 16) | 1);
  const list = buttons.get((772 << 16) | 16);
  const management = buttons.get((774 << 16) | 1);
  const openList = (player) => overview({ player, action: 0 });
  const viewParty = (player, party) => {
    openList(player);
    list({ player, action: Parties.stateOf(player).listed.indexOf(party) });
  };
  return {
    Parties, startup, emitted, prompts, openList, viewParty,
    inspectObelisk(player) {
      const definition = { getName: () => 'Grouping Obelisk', getInteractions: () => ['Inspect'] };
      const event = { player, definition, clickType: 1 };
      for (const handler of objects) handler(event);
      assert.equal(event.handled, true);
    },
    clickListRow(player, row) {
      list({ player, action: row });
    },
    advanceCycle(ticks) {
      cycle += ticks;
    },
    makeParty(player) {
      overview({ player, action: 1 });
      return Parties.currentParty(player);
    },
    /** Opens the party from the list and presses the panel's context button (Apply for a non-member). */
    applyTo(player, party) {
      viewParty(player, party);
      management({ player, action: 4 });
    },
    pressMemberOption(player) {
      management({ player, action: 4 });
    },
    pressManagement(player, action) {
      management({ player, action });
    },
    pressPreset(player, slot) {
      buttons.get((774 << 16) | 98)({ player, slot, opId: 1 });
    },
    choose(player, action) {
      return MultiChatboxPrompt.handleInterfaceActionClick({
        player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, action,
      });
    },
    tick() {
      core.TaskManager.process();
    },
  };
}

function boardPlayer(name, where = IN_LOBBY) {
  const attributes = new Map();
  const sent = [];
  let main = -1;
  let chatbox = -1;
  const sender = new Proxy({
    getVarbit: () => 0,
    getChatboxGroupId: () => chatbox,
    isChatboxInterface: (id) => chatbox === id,
  }, {
    get: (target, key) => target[key] ?? ((...args) => {
      sent.push([key, ...args]);
      if (player.closeBoardInterface) {
        if (key === 'sendInterface') main = args[0];
        if (key === 'sendChatboxInterface') chatbox = args[0];
        if (key === 'sendInterfaceRemoval') {
          const closed = [chatbox, main];
          main = chatbox = -1;
          for (const interfaceId of closed) if (interfaceId >= 0) player.closeBoardInterface(interfaceId);
        }
      }
      return sender;
    }),
  });
  const player = {
    name, messages: [], statements: 0, sent, where,
    getUsername: () => name, getDisplayName: () => name,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    sendMessage(message) { this.messages.push(message); },
    getPacketSender: () => sender,
    getDialogueManager: () => ({ startDialogues: () => { player.statements++; } }),
    getSkillManager: () => ({ getMaxLevel: () => 99, getCombatLevel: () => 126 }),
    getInterfaceId: () => main,
    getLocation: () => ({ getX: () => player.where.x, getY: () => player.where.y, getZ: () => 0 }),
  };
  return player;
}

function disbandAll(Parties) {
  for (const party of [...Parties.lobbyParties]) party.disband();
}

function partyOrderFixture(t) {
  const [lead, ann, bo, cy, applicant, blocked, observer] =
    ['Lead', 'Ann', 'Bo', 'Cy', 'Applicant', 'Blocked', 'Observer'].map((name) => boardPlayer(name));
  const viewers = [lead, ann, bo, cy, applicant, blocked, observer];
  const board = partyBoard([], { viewers });
  const { Parties } = board;
  t.after(() => disbandAll(Parties));

  const party = board.makeParty(lead);
  for (const member of [ann, bo, cy]) {
    board.applyTo(member, party);
    board.pressManagement(lead, 36);
    board.makeParty(member);
  }
  board.applyTo(blocked, party);
  board.pressManagement(lead, 44);
  board.applyTo(applicant, party);
  board.viewParty(observer, party);
  board.pressManagement(lead, 52);
  const incomingSettings = Parties.settingsOf(ann);
  assert.equal(incomingSettings.toggle('WALK_THE_PATH'), null);
  assert.equal(incomingSettings.toggle('ON_A_DIET'), null);
  incomingSettings.kcRequirement = 7;

  assert.deepEqual(party.players, [lead, ann, bo, cy]);
  assert.deepEqual(party.applicants, [applicant]);
  assert.deepEqual(party.blocked, [blocked]);
  assert.notEqual(party.settings.raidLevel, incomingSettings.raidLevel);
  assert.notEqual(party.settings.activeCount, incomingSettings.activeCount);
  for (const player of viewers) {
    player.sent.length = 0;
    player.messages.length = 0;
  }
  return { board, party, lead, ann, bo, cy, applicant, blocked, observer, viewers, incomingSettings };
}

function partyScript(player, id) {
  return player.sent.filter(([key, script]) => key === 'sendClientScript' && script === id)
    .map(([, , ...args]) => args);
}

function partyHud(player) {
  return player.sent.filter(([key, , widget]) => key === 'sendString' && widget === ((773 << 16) | 5))
    .map(([, text]) => text);
}

function openHandover(board, lead, slot = 21) {
  board.pressManagement(lead, slot);
  const prompt = board.prompts.get(lead);
  assert.ok(prompt, 'arrow opens the leadership confirmation');
  return prompt;
}

test.skip('retail leadership message box (mechanics-only handover goes directly to the menu)');
test.skip('retail leadership menu option text (mechanics-only handover uses original wording)');

for (const slot of [21, 28]) {
  test(`party panel arrow ${slot} confirms the handover, redraws views, then updates every member HUD`, (t) => {
    const { board, party, lead, ann, bo, cy, applicant, blocked, observer, viewers, incomingSettings } =
      partyOrderFixture(t);
    const oldSettings = party.settings;
    const oldBitmaps = [...oldSettings.bitmaps];
    const prompt = openHandover(board, lead, slot);

    assert.deepEqual(party.players, [lead, ann, bo, cy], 'waiting for confirmation preserves the order');
    assert.equal(party.settings, oldSettings);
    assert.deepEqual(prompt.texts, ['Make Ann the party leader', 'Keep the current leader']);
    assert.deepEqual(partyScript(lead, 58), [['Are you sure?', prompt.texts.join('|')]]);
    assert.equal(lead.getInterfaceId(), -1, 'the menu replaces the panel');
    assert.equal(board.choose(lead, 1), true);

    assert.deepEqual(party.players, [ann, lead, bo, cy]);
    assert.deepEqual(party.applicants, [applicant]);
    assert.deepEqual(party.blocked, [blocked]);
    assert.deepEqual(party.settings.toJSON(), incomingSettings.toJSON(), "the new leader's board");
    assert.ok(party.settings !== incomingSettings, "as the party's own copy");
    assert.deepEqual(oldSettings.bitmaps, oldBitmaps);
    for (const [player, rights] of [[lead, 1], [ann, 2], [bo, 1], [cy, 1], [applicant, 3], [blocked, 4], [observer, 0]]) {
      const rows = partyScript(player, 6722);
      assert.equal(rows.length, 8);
      assert.ok(rows.every(([view]) => view === rights));
      assert.deepEqual(rows.map(([, row]) => row.split('|')[0]), ['Ann', 'Lead', 'Bo', 'Cy', '', '', '', '']);
      const [view, kc, count, level, , ...bitmaps] = partyScript(player, 6729).at(-1);
      assert.deepEqual([view, kc, count, level, bitmaps],
        [rights, 7, incomingSettings.activeCount, incomingSettings.raidLevel, incomingSettings.bitmaps]);
    }
    assert.equal(lead.getInterfaceId(), 774, 'the former leader sees the member panel immediately');
    for (const member of party.players) assert.deepEqual(partyHud(member), [], 'HUD waits until the next tick');

    board.tick();
    for (const member of party.players) {
      assert.deepEqual(partyHud(member), ['Ann<br>Lead<br>Bo<br>Cy<br>-<br>-<br>-<br>-']);
    }
    assert.ok(viewers.every((player) => player.messages.length === 0), 'the swap is silent');
  });
}

test('party panel applies two deeper arrows once each in the order received in one tick', (t) => {
  const { board, party, lead, ann, bo, cy, viewers } = partyOrderFixture(t);
  const settings = party.settings;
  bo.getPacketSender().sendInterfaceRemoval();

  board.pressManagement(lead, 23);
  assert.deepEqual(party.players, [lead, ann, cy, bo], 'Move up on row 3 swaps with row 2');
  board.pressManagement(lead, 29);
  assert.deepEqual(party.players, [lead, cy, ann, bo], 'Move down on row 1 uses the new order');

  assert.equal(party.settings, settings);
  assert.equal(lead.statements, 0);
  for (const player of viewers) {
    assert.equal(board.prompts.has(player), false);
    assert.equal(player.messages.length, 0);
    const secondRows = partyScript(player, 6722).filter((_, i) => i % 8 === 1);
    assert.deepEqual(secondRows.map(([, row]) => row.split('|')[0]), player === bo ? [] : ['Ann', 'Cy']);
  }
  for (const member of party.players) {
    assert.deepEqual(partyHud(member), ['Lead<br>Ann<br>Cy<br>Bo<br>-<br>-<br>-<br>-',
      'Lead<br>Cy<br>Ann<br>Bo<br>-<br>-<br>-<br>-']);
  }
});

test('party panel ignores boundary, empty, member and in-raid arrow presses', (t) => {
  const { board, party, lead, ann, viewers } = partyOrderFixture(t);
  const order = [...party.players];
  const settings = party.settings;
  for (const slot of [20, 31, 26, 34]) board.pressManagement(lead, slot);
  board.pressManagement(ann, 21);
  lead.where = IN_NECROPOLIS;
  board.pressManagement(lead, 21);
  lead.where = IN_LOBBY;
  party.raid = {};
  board.pressManagement(lead, 21);
  board.pressManagement(lead, 23);
  assert.deepEqual(party.players, order);
  assert.equal(party.settings, settings);
  assert.ok(viewers.every((player) => !board.prompts.has(player) && !player.statements && !partyHud(player).length));
});

for (const dismiss of ['Cancel', 'close']) {
  test(`party panel ${dismiss} returns to the leadership panel without changing the party`, (t) => {
    const { board, party, lead, viewers } = partyOrderFixture(t);
    const order = [...party.players];
    const settings = party.settings;
    openHandover(board, lead);

    if (dismiss === 'Cancel') assert.equal(board.choose(lead, 2), true);
    else lead.getPacketSender().sendInterfaceRemoval();
    board.tick();

    assert.deepEqual(party.players, order);
    assert.equal(party.settings, settings);
    assert.equal(lead.getInterfaceId(), 774);
    assert.equal(partyScript(lead, 6729).at(-1)[0], 2);
    assert.ok(viewers.every((player) => !player.messages.length && !partyHud(player).length));
  });
}

for (const change of ['leaves', 'is kicked', 'disbands', 'starts the raid']) {
  test(`party panel confirmation cannot swap after the chosen member or party ${change}`, (t) => {
    const { board, party, lead, ann, viewers } = partyOrderFixture(t);
    const prompt = openHandover(board, lead);
    if (change === 'leaves') board.pressMemberOption(ann);
    if (change === 'is kicked') board.pressManagement(lead, 13);
    if (change === 'disbands') party.disband();
    if (change === 'starts the raid') party.raid = {};

    const order = [...party.players];
    const settings = party.settings;
    const messages = viewers.map((player) => player.messages.length);
    const huds = viewers.map((player) => partyHud(player).length);
    // Exercise the completion guard even when the intervening action also closed the prompt.
    if (!board.choose(lead, 1)) prompt.callbacks[0]();
    board.tick();

    assert.deepEqual(party.players, order);
    assert.equal(party.settings, settings);
    assert.deepEqual(viewers.map((player) => player.messages.length), messages);
    assert.deepEqual(viewers.map((player) => partyHud(player).length), huds);
  });
}

test('party member and applicant rows use uncoloured names and no trailing separator', (t) => {
  const { board, party, lead, applicant } = partyOrderFixture(t);
  board.makeParty(lead);
  board.viewParty(applicant, party);
  assert.deepEqual(partyScript(lead, 6722)[0], [2, 'Lead|126|99|99|99|99|99|99|99|0 / 0 / 0']);
  const row = ['Applicant|126|99|99|99|99|99|99|99|0 / 0 / 0'];
  assert.deepEqual(partyScript(lead, 6727), [row]);
  assert.deepEqual(partyScript(applicant, 6727), [row]);
});

test('party list closes the highlight around the viewer’s party leader and omits the final separator', (t) => {
  const { board, lead, ann, observer } = partyOrderFixture(t);
  board.makeParty(observer);
  for (const player of [lead, ann]) {
    board.openList(player);
    const rows = partyScript(player, 6601).map(([, row]) => row).filter(Boolean);
    assert.equal(rows.length, 2);
    const leaders = rows.map((row) => row.split('|')[0]);
    const byName = (name) => leaders.find((leader) => leader.replace(/<[^>]*>/g, '') === name);
    assert.equal(byName('Lead'), '<col=ffffff>Lead</col>');
    assert.equal(byName('Observer'), 'Observer');
    assert.ok(rows.every((row) => row.split('|').length === 14 && !row.endsWith('|')));
  }
});

function partyListFixture(t) {
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const viewer = boardPlayer('Viewer');
  const board = partyBoard([], { viewers: [viewer] });
  const { Parties } = board;
  const raids = [];
  t.after(() => {
    for (const raid of raids) {
      raid.dispose();
      raid.lobby.disband();
    }
    disbandAll(Parties);
  });

  return {
    ...board, viewer,
    open() {
      if (viewer.getInterfaceId() >= 0) viewer.getPacketSender().sendInterfaceRemoval();
      viewer.sent.length = 0;
      board.inspectObelisk(viewer);
      return partyScript(viewer, 6601);
    },
    start(leader) {
      const raid = Raid.begin(leader);
      assert.ok(raid, 'the party leader starts a raid');
      raids.push(raid);
      return raid;
    },
    click(row) {
      board.clickListRow(viewer, row);
    },
  };
}

function listLeaders(rows) {
  return rows.map(([, row]) => row.split('|')[0]);
}

function partyListRaider(name) {
  const inventory = { contains: () => false, getValidItems: () => [] };
  return Object.assign(boardPlayer(name), {
    getInventory: () => inventory,
    getHitpoints: () => 99,
    getNpcTransformationId: () => -1,
    setUntargetable() {},
    setLocation() {},
    resetAttributes() {},
  });
}

test('party list opens before sending all 45 rows, then enables the pause buttons', (t) => {
  const board = partyListFixture(t);
  const rows = board.open();
  assert.equal(board.viewer.getInterfaceId(), 772);
  assert.deepEqual(rows, Array.from({ length: 45 }, (_, i) => [i, '']));
  const packets = board.viewer.sent.filter(([packet, id]) =>
    (packet === 'sendInterface' && id === 772) || (packet === 'sendClientScript' && id === 6601)
      || (packet === 'sendInterfaceFlagsRange' && (id >>> 16) === 772));
  assert.deepEqual(packets[0], ['sendInterface', 772]);
  assert.deepEqual(packets.slice(-2), [
    ['sendInterfaceFlagsRange', (772 << 16) | 1, 0, 2, 1],
    ['sendInterfaceFlagsRange', (772 << 16) | 16, 0, 44, 1],
  ]);
  assert.deepEqual(packets.slice(1, -2), rows.map((row) => ['sendClientScript', 6601, ...row]));
});

test('party list is newest first, with ages in ticks since creation', (t) => {
  const board = partyListFixture(t);
  const [oldest, second, newest] = ['Oldest', 'Second', 'Newest'].map((name) => boardPlayer(name));
  board.makeParty(oldest);
  board.advanceCycle(7);
  board.makeParty(second);
  board.advanceCycle(4);
  board.makeParty(newest);

  const rows = board.open();
  assert.equal(board.viewer.getInterfaceId(), 772);
  assert.deepEqual(rows.map(([index]) => index), Array.from({ length: 45 }, (_, i) => i));
  assert.deepEqual(rows.slice(3).map(([, row]) => row), Array(42).fill(''));
  assert.deepEqual(listLeaders(rows.slice(0, 3)), ['Newest', 'Second', 'Oldest']);
  const ages = (rows) => rows.slice(0, 3).map(([, row]) => Number(row.split('|').at(-1)));
  assert.deepEqual(ages(rows), [0, 4, 11]);
  board.advanceCycle(11);
  assert.deepEqual(ages(board.open()), [11, 15, 22]);
});

test('party list keeps the raid row blank and clicks resolve the displayed row index', (t) => {
  const board = partyListFixture(t);
  const [oldest, raider, newest] = ['Oldest', 'Raider', 'Newest'].map((name) => boardPlayer(name));
  board.makeParty(oldest);
  board.advanceCycle(1);
  board.makeParty(raider);
  board.advanceCycle(1);
  board.makeParty(newest);
  const before = board.open();
  assert.equal(listLeaders([before[1]])[0], 'Raider');
  board.viewer.sent.length = 0;

  board.start(raider);
  assert.deepEqual(partyScript(board.viewer, 6601), [], 'the open list is not resent');
  board.click(1);
  assert.equal(board.viewer.getInterfaceId(), 772, 'the old row does not open a panel');
  assert.deepEqual(board.viewer.sent, []);
  assert.equal(board.viewer.statements, 0);
  assert.deepEqual(board.viewer.messages, []);

  board.advanceCycle(11);
  const after = board.open();
  assert.deepEqual(after[1], [1, '']);
  assert.deepEqual(listLeaders(after), ['Newest', '', 'Oldest', ...Array(42).fill('')]);
  assert.equal(Number(after[2][1].split('|').at(-1)), 13);

  board.viewer.sent.length = 0;
  board.click(1);
  assert.equal(board.viewer.getInterfaceId(), 772);
  assert.deepEqual(board.viewer.sent, []);
  assert.equal(board.viewer.statements, 0);
  assert.deepEqual(board.viewer.messages, []);
  board.click(2);
  assert.equal(board.viewer.getInterfaceId(), 774);
  assert.equal(partyScript(board.viewer, 6722)[0][1].split('|')[0], 'Oldest');
});

test('party list puts a new party ahead of a raid blank without filling it', (t) => {
  const board = partyListFixture(t);
  const [oldest, raider, newcomer] = ['Oldest', 'Raider', 'Newcomer'].map((name) => boardPlayer(name));
  const oldParty = board.makeParty(oldest);
  board.makeParty(raider);
  board.start(raider);
  const before = board.open();
  board.makeParty(newcomer);

  const after = board.open();
  assert.deepEqual(listLeaders(after.slice(0, 4)), ['Newcomer', '', 'Oldest', '']);
  assert.deepEqual(listLeaders(before.slice(0, 3)), ['', 'Oldest', '']);
  board.pressManagement(newcomer, 4);
  assert.equal(board.Parties.currentParty(newcomer), null, "the new party disbands in the lobby");
  assert.deepEqual(listLeaders(board.open().slice(0, 3)), ['', 'Oldest', '']);
  assert.equal(board.Parties.currentParty(oldest), oldParty);
});

for (const ending of ['last player leaves', 'last player logs out', 'raid fails']) {
  test(`party list frees the raid row when the ${ending}`, (t) => {
    const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
    const Retrieval = require('../plugins/minigames/toa/Retrieval.TombsOfAmascut');
    const board = partyListFixture(t);
    const older = boardPlayer('Older');
    const raider = partyListRaider('Raider');
    const teammate = partyListRaider('Teammate');
    board.makeParty(older);
    const party = board.makeParty(raider);
    party.addPlayer(teammate);
    const raid = board.start(raider);

    // With a logged-out teammate still in the lobby party, the final departure cannot free
    // the slot through LobbyParty.leave's empty-party path.
    raid.onAreaLeave(teammate, true);
    assert.deepEqual(raid.players, [raider]);
    assert.equal(raid.over, false);
    const during = board.open();
    if (ending === 'last player leaves') {
      raid.onAreaLeave(raider, false);
    } else if (ending === 'last player logs out') {
      raid.onAreaLeave(raider, true);
    } else {
      // Item retrieval and the delayed movement after defeat are outside the list fixture.
      t.mock.method(Retrieval, 'storeLost', () => 0);
      t.mock.method(Shared, 'fadeMove', () => {});
      raid.fail();
    }
    assert.equal(raid.over, true);
    assert.equal(party.raid, null);
    assert.ok(party.players.includes(teammate), 'the lobby party did not empty');
    assert.deepEqual(listLeaders(board.open().slice(0, 3)), ['Older', '', '']);
    assert.deepEqual(listLeaders(during.slice(0, 3)), ['', 'Older', '']);
  });
}

test('party list capacity counts a party in its raid', (t) => {
  const board = partyListFixture(t);
  const raider = boardPlayer('Raider');
  board.makeParty(raider);
  const raid = board.start(raider);
  for (let i = 0; i < 44; i++) assert.ok(board.makeParty(boardPlayer(`Leader${i}`)));
  const newcomer = boardPlayer('Newcomer');
  assert.equal(board.makeParty(newcomer) === null, true, '45 occupied slots refuse a new party');
  assert.match(newcomer.messages[0], /^The list of lobby parties is currently full\./);
  raid.dispose();
  assert.ok(board.makeParty(newcomer), 'disposing a raid frees room to recruit');
});

test('party panel sends preset flags to each viewer and refuses a member’s preset click', (t) => {
  const { board, party, lead, ann, applicant, blocked, observer } = partyOrderFixture(t);
  for (const viewer of [lead, ann, applicant, blocked, observer]) {
    board.viewParty(viewer, party);
    assert.ok(viewer.sent.some(([name, widget, first, last, flags]) =>
      name === 'sendInterfaceFlagsRange' && widget === ((774 << 16) | 98) && first === 0 && last === 5 && flags === 6),
      `${viewer.name} receives the preset events`);
  }
  ann.sent.length = 0;
  board.pressPreset(ann, 0);
  assert.deepEqual(ann.sent, []);
  assert.equal(board.prompts.has(ann), false);
});

test('the Tombs of Amascut tell Grouping at startup that a raid takes 8', () => {
  const board = partyBoard();
  assert.equal(board.startup.length, 1, 'one startup hook');
  board.startup[0]({});
  assert.deepEqual(board.emitted, [['grouping:activity', { name: 'Tombs of Amascut', maxSize: 8 }]]);
});

test("a group leader's new party takes in the group members in the lobby; the others are told how to follow", () => {
  const leader = boardPlayer('Leader');
  const near = boardPlayer('Near');
  const applying = boardPlayer('Applying');
  const away = boardPlayer('Away', IN_NECROPOLIS);
  const busy = boardPlayer('Busy');
  const offline = Object.assign(boardPlayer('Offline'), { online: false });
  const stranger = boardPlayer('Stranger');
  const board = partyBoard([[leader, near, applying, away, busy, offline]]);
  const { Parties } = board;
  const other = Parties.createParty(stranger);
  other.addPlayer(busy);
  other.apply(applying);
  try {
    const party = board.makeParty(leader);
    assert.deepEqual(party.players, [leader, near, applying], 'in the lobby, in no party, in the group order');
    assert.deepEqual(party.applicants, []);
    for (const member of [near, applying]) {
      assert.equal(Parties.currentParty(member), party);
      assert.ok(member.sent.some(([key, id, value]) => key === 'sendVarbit' && id === 14345 && value === 1), `${member.name}: PARTY_STATUS`);
      assert.ok(member.sent.some(([key, text]) => key === 'sendString' && text.startsWith('Leader<br>Near<br>Applying<br>-')), `${member.name}: overlay 773's names`);
      assert.deepEqual(member.messages, ['You have joined the party of Leader.']);
    }
    assert.equal(other.applicants.includes(applying), false, 'an application elsewhere is withdrawn, as on joining any party');
    assert.equal(Parties.stateOf(applying).applied, null);
    assert.deepEqual(away.messages, [GROUP_TOLD('Leader')], 'outside the lobby: told');
    assert.deepEqual(busy.messages, [GROUP_TOLD('Leader')], 'in another party: told');
    assert.deepEqual(other.players, [stranger, busy], 'and left in it');
    assert.equal(Parties.currentParty(busy), other);
    assert.deepEqual(leader.messages, [], 'the group fits');
    assert.deepEqual(stranger.messages, []);
  } finally {
    disbandAll(Parties);
  }
});

test("a group leader's party takes in at most 8; the leader hears the group is too big, the rest are told", () => {
  const group = Array.from({ length: 10 }, (_, i) => boardPlayer(i === 0 ? 'Leader' : `Member${i}`));
  const board = partyBoard([group]);
  try {
    const party = board.makeParty(group[0]);
    assert.deepEqual(party.players, group.slice(0, 8));
    assert.deepEqual(group[0].messages, ['Your group has 10 players; Tombs of Amascut takes at most 8.']);
    for (const member of group.slice(1, 8)) assert.deepEqual(member.messages, ['You have joined the party of Leader.']);
    for (const member of group.slice(8)) {
      assert.deepEqual(member.messages, [GROUP_TOLD('Leader')]);
      assert.equal(board.Parties.currentParty(member), null);
    }
  } finally {
    disbandAll(board.Parties);
  }
});

test("a group member applying to their group's party is accepted at once; declined or to a full party, they wait as before", () => {
  const leader = boardPlayer('Leader');
  const mate = boardPlayer('Mate', IN_NECROPOLIS);
  const declined = boardPlayer('Declined');
  const late = boardPlayer('Late');
  const board = partyBoard([[leader, mate, declined, late]]);
  const { Parties } = board;
  try {
    // Everyone but the leader is away when the party is made; Declined is then declined (blocked).
    declined.where = IN_NECROPOLIS;
    late.where = IN_NECROPOLIS;
    const party = board.makeParty(leader);
    assert.deepEqual(party.players, [leader]);
    party.blocked.push(declined);

    mate.where = IN_LOBBY;
    board.applyTo(mate, party);
    assert.deepEqual(party.players, [leader, mate], 'let straight in');
    assert.deepEqual(party.applicants, []);
    assert.equal(Parties.currentParty(mate), party);
    assert.deepEqual(mate.messages, [GROUP_TOLD('Leader'), 'You have applied to join the party of Leader.',
      'Your application to the party of Leader has been accepted.']);
    assert.deepEqual(leader.messages, ['You have accepted Mate into your party.'], "as the leader's Accept");

    declined.where = IN_LOBBY;
    board.applyTo(declined, party);
    assert.equal(declined.statements, 1, '"You have been declined by this party."');
    assert.deepEqual(party.players, [leader, mate]);
    // Even from a panel drawn before the decline, a declined member only applies.
    Parties.stateOf(declined).viewingValue = 0;
    board.pressMemberOption(declined);
    assert.deepEqual(party.players, [leader, mate], 'still declined');
    assert.deepEqual(party.applicants, [declined]);

    for (let i = 0; i < 6; i++) party.addPlayer(boardPlayer(`Filler${i}`));
    leader.messages.length = 0;
    late.where = IN_LOBBY;
    board.applyTo(late, party);
    assert.equal(party.players.length, 8);
    assert.equal(party.players.includes(late), false, 'a full party: waits in the applicants');
    assert.deepEqual(party.applicants, [declined, late]);
    assert.deepEqual(leader.messages, [], 'no "Your party is full."');
  } finally {
    disbandAll(Parties);
  }
});

test('without a group, or a group of which they are not the leader, the board is as before', () => {
  for (const grouping of [true, false]) {
    const solo = boardPlayer('Solo');
    const stranger = boardPlayer('Stranger');
    const groupLeader = boardPlayer('GroupLeader');
    const member = boardPlayer('Member');
    const other = boardPlayer('Other');
    const board = partyBoard([[groupLeader, member, other]], { grouping });
    const { Parties } = board;
    try {
      const party = board.makeParty(solo);
      assert.deepEqual(party.players, [solo]);
      board.applyTo(stranger, party);
      assert.deepEqual(party.players, [solo], 'applying waits for the leader');
      assert.deepEqual(party.applicants, [stranger]);
      assert.deepEqual(stranger.messages, ['You have applied to join the party of Solo.']);
      assert.deepEqual(solo.messages, []);

      const memberParty = board.makeParty(member);
      assert.deepEqual(memberParty.players, [member], "a member's party doesn't take the group in");
      board.applyTo(stranger, memberParty);
      assert.deepEqual(memberParty.applicants, [stranger], 'nor lets a stranger in');
      for (const player of [groupLeader, member, other]) assert.deepEqual(player.messages, []);
    } finally {
      disbandAll(Parties);
    }
  }
});

test('struct reads decode the struct archive once, so the first party (44 invocation structs) does not stall', () => {
  const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
  const { CacheIndexDat2 } = require('../dist/game/cache/codec/rs/cache/CacheIndex');
  CachePipeline.initialize();
  CacheDefinitions.structArchive = undefined;
  CacheDefinitions.structParams.clear();
  const fromStore = CacheIndexDat2.fromStore;
  let reads = 0;
  CacheIndexDat2.fromStore = (...args) => { reads++; return fromStore.apply(CacheIndexDat2, args); };
  try {
    for (const id of [417, 418, 419, 420, 2971]) CacheDefinitions.getStructParams(id);
  } finally {
    CacheIndexDat2.fromStore = fromStore;
  }
  assert.equal(reads, 1, 'one decode for every struct');
  assert.equal(CacheDefinitions.getStructParams(2971).get(1160), 'Insanity');
});

test('raid scaling rounds hitpoints as the Wiki DPS calculator does; Zebak matches the checkpoints', () => {
  const { Raid } = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const scaled = (base, raidLevel, size) => {
    const raid = Object.assign(Object.create(Raid.prototype), { settings: { raidLevel }, original: { size } });
    let hp = 0;
    raid.scale({ getDefinition: () => ({ getHitpoints: () => base }), setMaxHitpoints: (v) => { hp = v; }, setHitpoints() {}, setRollFactor() {} }, 0);
    return hp;
  };
  assert.deepEqual([scaled(580, 0, 1), scaled(580, 150, 1), scaled(580, 300, 1), scaled(580, 150, 2)], [580, 930, 1280, 1760]);
  assert.equal(scaled(150, 100, 1), 210, 'to 5 between 100 and 300');
  assert.equal(scaled(48, 100, 1), 67, 'not rounded below 100');
});

test("Zebak (Wiki, captures): rocks wear down, the first roar breaks the jugs, clouds pay for moving, the barrage, enrage and his Defence floor", () => {
  CachePipeline.initialize();
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  let ZebakRoom = null;
  const register = Raid.registerRoom;
  Raid.registerRoom = (key, Room) => { if (key === 'CRONDIS_BOSS') ZebakRoom = Room; };
  const noop = () => {};
  require('../plugins/minigames/toa/Zebak.TombsOfAmascut')(new Proxy({ core: PluginManager.getCoreApi() }, { get: (t, k) => k in t ? t[k] : noop }));
  Raid.registerRoom = register;
  const { Location } = require('../dist/game/model/Location');
  const hits = new Map();
  const mob = (name, x, y, hp = 100) => ({
    name, hp, max: hp, loc: new Location(x, y, 0), transform: -1, tick: [],
    getHitpoints() { return this.hp; }, setHitpoints(v) { this.hp = v; },
    getMaxHitpoints() { return this.max; }, getLocation() { return this.loc; },
    getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: (list) => hits.set(name, (hits.get(name) ?? 0) + list.reduce((s, h) => s + h.getDamage(), 0)) }) }),
    // A hit that lands on its own tick, as the engine's own decrementHealth + addTickHit pair.
    decrementHealth(hit) { hit.setHealthLost(Math.min(this.hp, hit.getDamage())); this.hp = Math.max(0, this.hp - hit.getDamage()); return hit; },
    addTickHit(hit) { this.tick.push(hit); },
    setNpcTransformationId(id) { this.transform = id; },
    getPrayerActive: () => [],
    performGraphic: noop,
    getPacketSender() { const sender = new Proxy({}, { get: () => () => sender }); return sender; },
  });
  const room = Object.assign(Object.create(ZebakRoom.prototype), {
    boulders: [], jugs: new Set(), clouds: new Set(), queued: ['waves'], specialsDone: 2, lastPhase: false, attackSpeed: 7,
    raid: { damageFactor: () => 1 }, graphic: noop, push: noop, isSwimming: () => false, objectAt: () => null,
    later: (ticks, action) => action(), breakJug: (jug) => { jug.broken = true; },
  });
  room.challengePlayers = () => [player];
  const player = mob('player', 3930, 5408, 99);

  // Each roar wave takes 50 off every rock (Wiki); the first shows every jug its 5 on its own tick
  // and breaks it a tick later (223/00014 T+38).
  const rock = mob('rock', 3927, 5410, 150);
  const jug = mob('jug', 3935, 5410, 20);
  jug.__toaJug = { direction: null };
  room.boulders = [rock];
  room.jugs = new Set([jug]);
  room.scream(true);
  room.scream(false);
  assert.equal(hits.get('rock'), 100);
  assert.equal(jug.tick.length, 1, "the jug's 5 is on the wave's own tick, not queued behind it");
  assert.equal(jug.tick[0].getDamage(), 5);
  assert.equal(jug.tick[0].getSplatType(true), 17, "live's `hit id=17 value=5`");
  assert.equal(jug.broken, true);

  // A cloud loses 2 for each tile it moves.
  const cloud = mob('cloud', 3930, 5400, 30);
  cloud.getMovementQueue = () => ({ size: () => 1 });
  cloud.__toaCloud = { delay: 4, target: player, switchTicks: 5, last: new Location(3927, 5400, 0) };
  room.clouds = new Set([cloud]);
  room.tickClouds([player]);
  assert.equal(hits.get('cloud'), 6, 'three tiles moved');

  // The barrage (Wiki): 8-11 to those not praying Magic, healing him about two thirds of it.
  const zebak = mob('zebak', 3918, 5404, 1000);
  zebak.hp = 500;
  zebak.getCurrentDefinition = () => ({ getStats: () => [0, 0, 70] });
  let defence = 70;
  zebak.getDefenceLevel = () => defence;
  zebak.setDefenceLevel = (v) => { defence = v; };
  room.zebak = zebak;
  hits.delete('player');
  room.bloodBarrage([player]);
  assert.ok(hits.get('player') >= 8 && hits.get('player') <= 11, 'an 8-11 barrage');
  assert.ok(zebak.hp > 500 && zebak.hp < 500 + hits.get('player'), 'healed by less than it dealt');

  // His Defence drains to 50 at most; at 25% he enrages and a queued special is dropped.
  defence = 40;
  zebak.hp = 240;
  room.checkPhases();
  assert.equal(defence, 50);
  assert.equal(room.lastPhase, true);
  assert.deepEqual(room.queued, []);
  assert.equal(zebak.transform, 11732, 'TOA_ZEBAK_ENRAGED');
  assert.equal(room.attackSpeed, 4);
});

function toaApi(events = []) {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: (name, event) => events.push({ name, ...event }) });
  return Shared;
}

function playerStub(name = 'a') {
  const attributes = new Map();
  const empty = { contains: () => false, getAmount: () => 0, getValidItems: () => [] };
  const messages = [];
  const varbits = new Map();
  return {
    name, messages, varbits,
    getUsername: () => name,
    getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => empty, getEquipment: () => empty, getBank: () => empty, getBanks: () => [],
    sendMessage: (message) => messages.push(message),
    getPacketSender: () => ({ sendVarbit: (id, value) => varbits.set(id, value) }),
  };
}

test('the common table follows the Wiki: 27 entries, its divisors, the cache of runes always one', () => {
  toaApi();
  const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');
  const { commonTable, uniqueTable } = require('../plugins/minigames/toa/Loot.TombsOfAmascut');
  const table = commonTable(I);
  assert.equal(table.length, 27);
  const divisor = (id) => table.find(([entry]) => entry === id)[1];
  assert.equal(divisor(I.MAHOGANY_LOGS), 180);
  assert.equal(divisor(I.TOADFLAX_SEED), 2000);
  assert.equal(divisor(I.RANARR_SEED), 2500);
  assert.equal(divisor(I.TORSTOL_SEED), 3200);
  assert.equal(divisor(I.SNAPDRAGON_SEED), 3200);
  assert.equal(divisor(I.CACHE_OF_RUNES), 0);
  // The Wiki's table of chances, as weights: 24 up to 300, 22 at 350, 19 at 400, 18 at 450, 16.5 at 500.
  const weights = (level) => {
    const rows = uniqueTable(I, level);
    return { total: rows.reduce((sum, row) => sum + row.weight, 0), fang: rows.find((row) => row.id === I.OSMUMTENS_FANG).weight, light: rows.find((row) => row.id === I.LIGHTBEARER).weight };
  };
  assert.deepEqual(weights(150), { total: 24, fang: 7, light: 7 });
  assert.deepEqual(weights(350), { total: 22, fang: 6, light: 6 });
  assert.deepEqual(weights(400), { total: 19, fang: 4, light: 5 });
  assert.deepEqual(weights(450), { total: 18, fang: 4, light: 4 });
  assert.deepEqual(weights(500), { total: 16.5, fang: 3, light: 3.5 });
  assert.deepEqual(weights(600), weights(500), 'held past 500');
  assert.equal(weights(325).fang, 6.5, 'between the Wiki checkpoints');
});

test('challenge rewards (Wiki): the kit at 350, the ornament kit at 425, remnants need the path at 4, one per raid, phalanx at 500', () => {
  toaApi();
  const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');
  const Rewards = require('../plugins/minigames/toa/Loot.TombsOfAmascut');
  const roll = (raidLevel, invocations, pathLevels = [0, 0, 0, 0], totalDeaths = 0) => {
    const player = playerStub();
    Rewards.rollRaidLoot({ players: [player], raidLevel, totalDeaths, lootPoints: () => 1500, pathLevels, settings: { isActive: (key) => invocations.includes(key) } });
    return Rewards.lootOf(player).map((entry) => entry.id);
  };
  assert.ok(!roll(349, []).includes(I.MASORI_CRAFTING_KIT));
  assert.ok(roll(350, []).includes(I.MASORI_CRAFTING_KIT));
  assert.ok(!roll(424, []).includes(I.MENAPHITE_ORNAMENT_KIT));
  assert.ok(roll(425, []).includes(I.MENAPHITE_ORNAMENT_KIT));
  assert.ok(roll(500, []).includes(I.CURSED_PHALANX));
  assert.ok(!roll(500, [], [0, 0, 0, 0], 1).includes(I.CURSED_PHALANX), 'any death in the party loses them');
  const akkha = ['DOUBLE_TROUBLE', 'KEEP_BACK', 'STAY_VIGILANT', 'FEELING_SPECIAL'];
  const zebak = ['NOT_JUST_A_HEAD', 'ARTERIAL_SPRAY', 'BLOOD_THINNERS', 'UPSET_STOMACH'];
  const wardens = ['ANCIENT_HASTE', 'ACCELERATION', 'PENETRATION', 'OVERCLOCKED', 'OVERCLOCKED_2', 'INSANITY'];
  const het = [0, 0, 4, 0]; // Shared.PATHS' order: Apmeken, Scabaras, Het, Crondis
  assert.ok(!roll(450, akkha).includes(I.REMNANT_OF_AKKHA), 'the path must be at level 4');
  assert.ok(roll(450, akkha, het).includes(I.REMNANT_OF_AKKHA));
  assert.ok(roll(450, wardens).includes(I.ANCIENT_REMNANT), 'the Wardens need only their invocations');
  const both = roll(450, [...akkha, ...zebak], [0, 0, 4, 4]);
  assert.ok(both.includes(I.REMNANT_OF_AKKHA) && !both.includes(I.REMNANT_OF_ZEBAK), 'one a raid, Akkha first (Mod Ash)');
});

test('the chest elite clue: 1% per 2,000 points to 25%, times 1.05 at the Elite Combat Achievements tier (Wiki, Mod Ash)', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const Rewards = require('../plugins/minigames/toa/Loot.TombsOfAmascut');
  let elite = false;
  Shared.bind({
    core: PluginManager.getCoreApi(),
    emitCustomEvent: (name, request) => { if (name === 'combat-achievements:tier') request.currentThresholdMet = elite; },
  });
  t.after(() => toaApi());
  assert.equal(Rewards.clueChancePercent(playerStub(), 40000), 20);
  elite = true;
  assert.equal(Rewards.clueChancePercent(playerStub(), 40000), 21);
  assert.equal(Rewards.clueChancePercent(playerStub(), 999999), 26.25, 'the 25% cap, then the multiplier');
  // 40,000 points is a 20% clue, 21% at the Elite tier; a 20.5% roll separates them.
  t.mock.method(Math, 'random', () => 0.205);
  const roll = () => {
    const player = playerStub();
    Rewards.rollRaidLoot({ players: [player], raidLevel: 0, totalDeaths: 1, lootPoints: () => 40000, pathLevels: [0, 0, 0, 0], settings: { isActive: () => false } });
    return Rewards.lootOf(player).map((entry) => entry.id);
  };
  elite = false;
  assert.ok(!roll().includes(I.CLUE_SCROLL_ELITE_), '20.5% misses a 20% clue');
  elite = true;
  assert.ok(roll().includes(I.CLUE_SCROLL_ELITE_), '20.5% makes a 21% clue');
});

test('ambrosia acts as an antidote++ dose: it cures and grants 12 minutes of poison immunity (Wiki)', (t) => {
  CachePipeline.initialize();
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  t.mock.method(Raid, 'onRaidArea', () => {});
  let consume = null;
  require('../plugins/minigames/toa/Supplies.TombsOfAmascut')({
    core: PluginManager.getCoreApi(),
    onItemFirstAction: (handler) => { consume = handler; },
    emitCanDrink: () => true,
  });
  t.after(() => toaApi());

  const immunityStarts = [];
  const levels = new Map();
  const player = boardPlayer('Ambrosia');
  Object.assign(player, {
    getTimers: () => ({ has: () => false, registers: () => {} }),
    getInventory: () => ({ deleteAtSlot: () => {}, setItem: () => {}, refreshItems: () => {} }),
    getSkillManager: () => ({
      getMaxLevel: () => 99,
      getCurrentLevel: (skill) => levels.get(skill) ?? 99,
      setCurrentLevels: (skill, value) => levels.set(skill, value),
    }),
    getCombat: () => ({ getPoisonImmunityTimer: () => ({ secondsRemaining: () => 0, start: (seconds) => immunityStarts.push(seconds) }) }),
    getHitpoints: () => 50, setHitpoints: () => {},
    setRunEnergy: () => {}, setPoisonDamage: () => {}, setVenomed: () => {},
    performAnimation: () => {},
  });
  const party = Parties.createParty(player);
  const raid = new Raid.Raid(party, player);
  t.after(() => { raid.dispose(); party.disband(); });
  player.setAttribute(Raid.ATTR_RAID, raid);
  player.where = { x: 3900, y: 5300 };
  assert.equal(consume({ player, itemId: I.AMBROSIA_2_, slot: 0 }), true);
  assert.deepEqual(immunityStarts, [720], 'a 12-minute antidote++ dose');
  assert.ok(player.messages.includes('You drink the ambrosia. You feel reinvigorated.'));
});

test("invocations: the Wiki's levels from the cache structs, its time penalties, its modes", () => {
  const { CachePipeline } = require('../dist/game/cache/CachePipeline');
  CachePipeline.initialize();
  const Shared = toaApi();
  const { definitions, byKey, InvocationSettings } = require('../plugins/minigames/toa/Invocations.TombsOfAmascut');
  assert.equal(definitions().length, 44);
  const wiki = {
    TRY_AGAIN: 5, PERSISTENCE: 10, SOFTCORE_RUN: 15, HARDCORE_RUN: 25, WALK_FOR_IT: 10, JOG_FOR_IT: 15, RUN_FOR_IT: 20, SPRINT_FOR_IT: 25,
    NEED_SOME_HELP: 15, NEED_LESS_HELP: 25, NO_HELP_NEEDED: 40, WALK_THE_PATH: 50, PATHSEEKER: 15, PATHFINDER: 40, PATHMASTER: 50,
    QUIET_PRAYERS: 20, DEADLY_PRAYERS: 20, ON_A_DIET: 15, DEHYDRATION: 30, OVERLY_DRAINING: 15, LIVELY_LARVAE: 5, MORE_OVERLORDS: 15,
    BLOWING_MUD: 10, MEDIC: 15, AERIAL_ASSAULT: 10, NOT_JUST_A_HEAD: 15, ARTERIAL_SPRAY: 10, BLOOD_THINNERS: 5, UPSET_STOMACH: 15,
    DOUBLE_TROUBLE: 20, KEEP_BACK: 10, STAY_VIGILANT: 15, FEELING_SPECIAL: 20, MIND_THE_GAP: 10, GOTTA_HAVE_FAITH: 10, JUNGLE_JAPES: 5,
    SHAKING_THINGS_UP: 10, BOULDERDASH: 10, ANCIENT_HASTE: 10, ACCELERATION: 10, PENETRATION: 10, OVERCLOCKED: 10, OVERCLOCKED_2: 10, INSANITY: 50,
  };
  for (const [key, level] of Object.entries(wiki)) assert.equal(byKey(key).level, level, key);
  const penalty = (key) => {
    const settings = new InvocationSettings();
    settings.set(key, true);
    return settings.timePenalty();
  };
  assert.deepEqual(['WALK_FOR_IT', 'JOG_FOR_IT', 'RUN_FOR_IT', 'SPRINT_FOR_IT'].map(penalty), [20, 30, 40, 50]);
  assert.deepEqual([149, 150, 299, 300].map(Shared.modeName), ['Entry', 'Normal', 'Normal', 'Expert']);
});

test('combat achievements: a party failure names who, a personal one says You, each once, and tasks finish only in their mode', () => {
  const events = [];
  const Shared = toaApi(events);
  // Combat Achievements sends the failure line ("combat-achievements:failed"), as with its settings on.
  Shared.bind({ core: Shared.api().core, emitCustomEvent: (name, event) => {
    events.push({ name, ...event });
    if (name === 'combat-achievements:failed') event.player.sendMessage(`You have failed <col=0cc919>${event.task}</col>: ${event.reason}`);
  } });
  const CA = require('../plugins/minigames/toa/CombatAchievements.TombsOfAmascut');
  const a = playerStub('a');
  const b = playerStub('b');
  const members = new Map([[a, { failedTasks: new Set(), earnedTasks: new Set() }], [b, { failedTasks: new Set(), earnedTasks: new Set() }]]);
  const raid = { players: [a, b], failedTasks: new Set(), raidLevel: 150, member: (player) => members.get(player) };
  CA.failed(raid, 'Perfect Crondis', 'a lost water from their container.');
  CA.failed(raid, 'Perfect Crondis', 'a lost water again.');
  assert.deepEqual(a.messages, ['You have failed <col=0cc919>Perfect Crondis</col>: a lost water from their container.']);
  assert.equal(b.messages.length, 1);
  CA.failed(raid, 'Dropped the ball', 'You dropped an orb.', a);
  assert.equal(a.messages.length, 2);
  assert.equal(b.messages.length, 1);
  assert.equal(CA.live(raid, 'Dropped the ball', a), false);
  assert.equal(CA.live(raid, 'Dropped the ball', b), true);
  const finished = () => events.filter((e) => e.name === 'combat-achievements:complete').map((e) => [e.player, e.task]);
  CA.completed(raid, 'Dropped the ball');
  assert.deepEqual(finished(), [[b, 'Dropped the ball']]);
  CA.completed(raid, 'Perfect Crondis');
  assert.equal(finished().length, 1, 'failed for the party');
  CA.completed(raid, "Rockin' around the croc", [a]);
  assert.equal(finished().length, 1, 'an Expert task at raid level 150');
});

test('the composites need both tasks in one run, Insanity at Expert', () => {
  const events = [];
  toaApi(events);
  const CA = require('../plugins/minigames/toa/CombatAchievements.TombsOfAmascut');
  const a = playerStub('a');
  const members = new Map([[a, { failedTasks: new Set(), earnedTasks: new Set() }]]);
  const raid = { players: [a], failedTasks: new Set(), raidLevel: 300, member: (player) => members.get(player) };
  const tasks = () => events.filter((e) => e.name === 'combat-achievements:complete').map((e) => e.task);
  CA.completed(raid, 'Perfect Scabaras');
  assert.ok(!tasks().includes('Perfection of Scabaras'));
  CA.completed(raid, 'Perfect Kephri');
  assert.ok(tasks().includes('Perfection of Scabaras'));
  CA.completed(raid, 'Perfect Wardens');
  assert.ok(tasks().includes('Insanity'));
});

test("path levels go to each path's own varbit, and the HUD names its current path as the capture does", () => {
  const Shared = toaApi();
  const byKey = (key) => Shared.PATHS.find((path) => path.key === key);
  assert.deepEqual(['SCABARAS', 'HET', 'APMEKEN', 'CRONDIS'].map((key) => byKey(key).hud), [1, 2, 3, 4]);
  assert.deepEqual(['CRONDIS', 'SCABARAS', 'HET', 'APMEKEN'].map((key) => byKey(key).levelVarbit), [14376, 14377, 14378, 14379]);
});

test('Walk the Path raises two paths, then one and one, and says so as the boss dies', () => {
  toaApi();
  const { Raid } = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const lines = [];
  const raid = Object.assign(Object.create(Raid.prototype), {
    settings: { isActive: (key) => key === 'WALK_THE_PATH' }, players: [], pathsCompleted: [], pathLevels: [0, 0, 0, 0],
    broadcast: (line) => lines.push(line), sendPathLevels: () => {},
  });
  raid.completePath('CRONDIS');
  assert.equal(lines.length, 2);
  assert.equal(raid.pathLevels.reduce((sum, level) => sum + level, 0), 2);
  assert.equal(raid.pathLevels[3], 0, 'never the finished path');
  raid.completePath('CRONDIS');
  assert.equal(lines.length, 2, 'once a path');
  raid.completePath('HET');
  raid.completePath('APMEKEN');
  raid.completePath('SCABARAS');
  assert.equal(raid.pathLevels.reduce((sum, level) => sum + level, 0), 4);
});

test('the unique chance follows the Wiki worked example', () => {
  toaApi();
  const { uniqueChancePercent } = require('../plugins/minigames/toa/Loot.TombsOfAmascut');
  assert.equal(uniqueChancePercent(37000, 400).toFixed(2), '10.00', 'the Wiki: 1% per 3,700 points at raid level 400');
  assert.equal(uniqueChancePercent(64000, 150), 64000 / (10500 - 3000));
});

test("titles: the Wiki's conditions in the varbits' order, The Leech never for the top damager", () => {
  toaApi();
  const { TITLES } = require('../plugins/minigames/toa/Summary.TombsOfAmascut');
  assert.equal(TITLES.length, 18);
  const member = (over) => ({ damageDone: 0, damageTaken: 0, deaths: 0, tallies: {}, roomScores: [], loadoutValue: 0, ...over });
  const leech = TITLES[2];
  const low = member({ damageDone: 10, roomScores: [1, 1, 1, 1, 1] });
  const high = member({ damageDone: 99, roomScores: [9, 9, 9, 9, 9] });
  assert.equal(leech.earned(low, [low, high]), true);
  assert.equal(leech.earned(high, [low, high]), false);
  const swimmer = TITLES[0];
  assert.equal(swimmer.earned(member({ tallies: { swimTicks: 50 } }), []), true);
  assert.equal(swimmer.earned(member({ tallies: { swimTicks: 49 } }), []), false);
  assert.equal(TITLES[8].earned(member({ tallies: { orbsDropped: 21 } }), []), true, 'The Baller: more than 20');
  assert.equal(TITLES[8].earned(member({ tallies: { orbsDropped: 20 } }), []), false);
});

test("the escape crystal is the raids' one (tob_teleport), not the Gauntlet's", () => {
  CachePipeline.initialize();
  const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
  const Shared = toaApi();
  const crystal = CacheDefinitions.getItem(Shared.escapeCrystalId());
  assert.equal(crystal.name, 'Escape crystal');
  // Played over the MCP: with 25961 (gauntlet_escape_crystal, only "Activate") none of these fired.
  assert.deepEqual(crystal.inventoryActions.slice(0, 4), ['Teleport', 'Wear', 'Auto-afk', 'Configure']);
});

/** Registers a unit against a recording api: every hook call is kept by name. */
function recordingApi() {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const calls = [];
  const core = PluginManager.getCoreApi();
  const api = new Proxy({}, {
    get: (_, name) => (name === 'core' ? core : (...args) => { calls.push({ name, args }); }),
  });
  return { api, calls };
}

test("the escape crystal fires on every damage, direct hits included, and its Auto-afk check doesn't throw", () => {
  const Shared = toaApi();
  const Crystal = require('../plugins/minigames/toa/EscapeCrystal.TombsOfAmascut');
  const { api, calls } = recordingApi();
  Crystal(api);
  // Shared.damage queues raw HitDamage and never reaches the hit-modify hook (Zebak's blood barrage).
  assert.ok(calls.some((call) => call.name === 'onCustomEvent' && call.args[0] === 'combat:damage-apply'));
  assert.ok(!calls.some((call) => call.name === 'onPlayerHitModify'));
  assert.ok(!calls.some((call) => call.name === 'onItemAction' && call.args[1]?.Configure), "Configure is the crystal's own (the Theatre's unit)");
  toaApi();
  const player = playerStub('afk');
  const armed = { afk: true, delay: 30, ring: false, teammates: false };
  player.getInventory = () => ({ contains: (id) => id === Shared.escapeCrystalId() });
  // MovementQueue's isMoving is a boolean; isMovings() is the method.
  player.getMovementQueue = () => ({ isMoving: false, isMovings: () => false });
  player.__toaLoginCycle = Shared.cycle();
  assert.equal(Crystal.afkFires(player, armed), true, 'just logged in: fires at once');
  assert.equal(Crystal.afkFires(player, { ...armed, afk: false }), false, 'not armed');
  player.getMovementQueue = () => ({ isMoving: true, isMovings: () => true });
  assert.equal(Crystal.afkFires(player, armed), false, 'never while moving');
});

test("one crystal configuration serves both raids, and the Theatre's unit leaves the tombs' uses alone", () => {
  const TobCrystal = require('../plugins/minigames/tob/EscapeCrystal.TheatreOfBlood');
  const player = playerStub('both');
  player.getLocation = () => ({ getX: () => 3550, getY: () => 5161, getZ: () => 0 });
  player.setAttribute(TobCrystal.ATTR.AFK, true);
  player.setAttribute(TobCrystal.ATTR.DELAY, 2);
  player.setAttribute(TobCrystal.ATTR.TEAMMATES, true);
  const request = { player, afk: false, delay: 30, ring: false, teammates: false };
  TobCrystal.settingsOf(request);
  assert.deepEqual([request.afk, request.delay, request.ring, request.teammates], [true, 2, false, true]);
  // Played over the MCP after main's Theatre crystal arrived: Auto-afk armed at 2 seconds there was
  // invisible here, and its crystal-on-player claimed every use with "...in the Theatre of Blood".
  const { ItemIdentifiers } = require('../dist/util/ItemIdentifiers');
  const event = { player, target: playerStub('mate'), itemId: ItemIdentifiers.ESCAPE_CRYSTAL_2 };
  TobCrystal.useOnPlayer(event);
  assert.notEqual(event.handled, true);
  assert.deepEqual(player.messages, []);
});

test('leaving the raid mid-entomb lets the player walk again', () => {
  toaApi();
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const rooms = new Map();
  const register = Raid.registerRoom;
  Raid.registerRoom = (key, RoomClass) => rooms.set(key, RoomClass);
  try {
    require('../plugins/minigames/toa/Wardens.TombsOfAmascut')(recordingApi().api);
  } finally {
    Raid.registerRoom = register;
  }
  toaApi();
  let blocked = true;
  const player = { getMovementQueue: () => ({ setBlockMovement: (value) => { blocked = value; } }), performAnimation: () => {} };
  const room = { stoned: new Map([[player, 999999]]) };
  rooms.get('WARDENS_P1').prototype.onPlayerLeave.call(room, player);
  assert.equal(blocked, false);
  assert.equal(room.stoned.size, 0);
  assert.equal(typeof Raid.Room.prototype.onPlayerLeave, 'function', 'every room has the hook Raid.leave calls');
});

test("the raid's supplies can't be banked, through the deposit pot or anywhere", () => {
  toaApi();
  const Nexus = require('../plugins/minigames/toa/Nexus.TombsOfAmascut');
  const { api, calls } = recordingApi();
  Nexus(api);
  toaApi();
  const refuse = calls.find((call) => call.name === 'onCanBankItem').args[0];
  const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');
  const ask = (id) => {
    const event = { player: playerStub('bank'), item: { getId: () => id }, allow: null };
    refuse(event);
    return event;
  };
  const nectar = ask(I.NECTAR_4_);
  assert.equal(nectar.allow, false);
  assert.deepEqual(nectar.player.messages, ['A magical force prevents you from banking this item!']);
  assert.equal(ask(I.COINS).allow, null, 'everything else banks as normal');
});

test('the escape crystal never fires on a killing hit, and nothing lands between firing and the move out', () => {
  const Shared = toaApi();
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Crystal = require('../plugins/minigames/toa/EscapeCrystal.TombsOfAmascut');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { Mobile } = require('../dist/game/entity/impl/Mobile');
  const { HitDamage } = require('../dist/game/content/combat/hit/HitDamage');
  const { HitMask } = require('../dist/game/content/combat/hit/HitMask');
  const { Location } = require('../dist/game/model/Location');
  const { Item } = PluginManager.getCoreApi();
  // The settings request goes through the real dispatcher here, as on the server.
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: (name, event) => PluginManager.emitCustomEvent(name, event) });
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel), new Location(3550, 5161, 0)); // the Nexus, in the tombs
  player.setUsername('toacrystal');
  player.getInventory().setItem(0, new Item(Shared.escapeCrystalId(), 1));
  player.lastInputCycle = Shared.cycle() - 100; // idle a minute, past the 2 seconds
  const left = [];
  const raid = { member: () => ({ ghost: false }), players: [player], leave: (who, options) => left.push(options) };
  const raidOf = Raid.raidOf;
  Raid.raidOf = (who) => (who === player && left.length === 0 ? raid : null);
  PluginManager.customEventHooks.delete('combat:damage-apply');
  PluginManager.customEventHooks.delete('escape-crystal:settings');
  const api = PluginManager.createApi('ToaCrystalTest');
  api.onCustomEvent('combat:damage-apply', Crystal.damageApplied);
  api.onCustomEvent('escape-crystal:settings', (request) => Object.assign(request, { afk: true, delay: 2 }));
  try {
    // 5 HP and a 10: the hit kills in the raid, safely; the crystal stays and the player stays a member.
    player.setHitpoints(5);
    const lethal = new HitDamage(10, HitMask.RED);
    Mobile.prototype.decrementHealth.call(player, lethal);
    assert.equal(left.length, 0, 'no escape on the killing hit');
    assert.equal(player.getInventory().contains(Shared.escapeCrystalId()), true, 'the crystal kept');
    assert.equal(player.getHitpoints(), 0, 'the raid death goes ahead (overkill clamped to 5)');
    // A survivable hit fires it; a hit queued behind it, before the move out, lands as nothing.
    player.isDying = false;
    player.setHitpoints(50);
    Mobile.prototype.decrementHealth.call(player, new HitDamage(3, HitMask.RED));
    assert.equal(left.length, 1, 'escaped');
    assert.equal(player.getInventory().contains(Shared.escapeCrystalId()), false, 'crystal used');
    player.__toaEscapedCycle = -1; // as on a later tick: the same-tick guard isn't what stops it
    const queued = new HitDamage(60, HitMask.RED);
    Mobile.prototype.decrementHealth.call(player, queued);
    assert.equal(queued.getDamage(), 0, 'nothing lands during the teleport');
    assert.equal(player.getHitpoints(), 47);
    left[0].arrived();
    const outside = new HitDamage(4, HitMask.RED);
    Mobile.prototype.decrementHealth.call(player, outside);
    assert.equal(outside.getDamage(), 4, 'out of the tombs, hits land again');
  } finally {
    Raid.raidOf = raidOf;
    PluginManager.customEventHooks.delete('combat:damage-apply');
    PluginManager.customEventHooks.delete('escape-crystal:settings');
  }
});

test('logging out in the Nexus with an inventory escape crystal ejects instead of rejoining the party', () => {
  CachePipeline.initialize();
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { Location } = require('../dist/game/model/Location');
  const { Item, ItemIdentifiers: I } = PluginManager.getCoreApi();
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  const { api, calls } = recordingApi();
  require('../plugins/minigames/toa/Raid.TombsOfAmascut')(api);
  const login = calls.find((call) => call.name === 'onPlayerLogin').args[0];
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = (name, index) => {
    const p = new Player(new PlayerSession(channel), new Location(3550, 5161, 0));
    p.setUsername(name);
    p.setIndex(index);
    p.setHitpoints(10);
    return p;
  };
  const leader = player('toaleader', 101);
  const member = player('toamember', 102);
  const party = Parties.createParty(leader);
  party.addPlayer(member);
  const raid = new State.Raid(party, leader);
  const room = new State.Room(raid, { key: 'MAIN_HALL', spawn: { x: 3550, y: 5161, z: 0 }, spread: 0 });
  raid.rooms.set(room.key, room);
  raid.roomKey = room.key;
  for (const p of [leader, member]) {
    raid.member(p).roomKey = room.key;
    raid.area.enter(p);
  }
  leader.getInventory().setItem(0, new Item(Shared.escapeCrystalId(), 1));
  leader.getInventory().setItem(1, new Item(I.COINS, 100));
  State.registerRaidItems(I.NECTAR_4_);
  leader.getInventory().setItem(2, new Item(I.NECTAR_4_, 1));
  let nextParty;
  try {
    // Without a crystal, the member can rejoin the surviving leader.
    raid.area.leave(member, true);
    login({ player: member });
    assert.equal(State.raidOf(member), raid);
    assert.equal(Parties.currentParty(member), party);
    // Area.leave is the logout dispatch used by Player.onLogout; the member stays in the raid.
    raid.area.leave(leader, true);
    assert.equal(leader.getInventory().contains(Shared.escapeCrystalId()), false);
    assert.equal(leader.getInventory().getAmount(I.COINS), 100);
    assert.equal(party.players.includes(leader), false);
    assert.equal(State.absentees.has(leader.getUsername()), false);
    assert.equal(party.leader, member);
    assert.equal(raid.leader, member);
    login({ player: leader });
    assert.equal(State.raidOf(leader), null);
    assert.equal(Parties.currentParty(leader), null);
    assert.equal(leader.getLocation().getX(), Shared.LOBBY_RETURN.x);
    assert.equal(leader.getLocation().getY(), Shared.LOBBY_RETURN.y);
    assert.equal(leader.getInventory().getAmount(I.COINS), 100);
    assert.equal(raid.players.includes(member), true);
    assert.equal(leader.getInventory().contains(I.NECTAR_4_), false);
    nextParty = Parties.createParty(leader);
    assert.equal(Parties.currentParty(leader), nextParty);
  } finally {
    nextParty?.disband();
    raid.dispose();
    party.disband();
  }
});

test('active encounter logout distinguishes a crystal eject from a death and rejoin', () => {
  CachePipeline.initialize();
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { Location } = require('../dist/game/model/Location');
  const { Item } = PluginManager.getCoreApi();
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  const { api, calls } = recordingApi();
  require('../plugins/minigames/toa/Raid.TombsOfAmascut')(api);
  const login = calls.find((call) => call.name === 'onPlayerLogin').args[0];
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const makePlayer = (name, index) => {
    const p = new Player(new PlayerSession(channel), new Location(3550, 5161, 0));
    p.setUsername(name);
    p.setIndex(index);
    p.setHitpoints(10);
    return p;
  };
  for (const crystal of [false, true]) {
    const leader = makePlayer(`toaactiveleader${crystal}`, crystal ? 111 : 113);
    const member = makePlayer(`toaactivemember${crystal}`, crystal ? 112 : 114);
    const party = Parties.createParty(leader);
    party.addPlayer(member);
    const raid = new State.Raid(party, leader);
    const room = new State.Room(raid, { key: 'TEST', spawn: { x: 3550, y: 5161, z: 0 }, bounds: { minX: 3549, maxX: 3551, minY: 5160, maxY: 5162, z: 0 } });
    room.stage = State.STAGE.STARTED;
    let leaves = 0;
    room.onPlayerLeave = (p) => { if (p === member) leaves++; };
    raid.rooms.set(room.key, room);
    raid.roomKey = room.key;
    for (const p of [leader, member]) {
      raid.member(p).roomKey = room.key;
      raid.area.enter(p);
    }
    if (crystal) member.getInventory().setItem(0, new Item(Shared.escapeCrystalId(), 1));
    const memberState = raid.member(member);
    try {
      raid.area.leave(member, true);
      assert.equal(memberState.deaths, crystal ? 0 : 1);
      assert.equal(memberState.points, crystal ? 5000 : 4000);
      assert.equal(leaves, crystal ? 1 : 0);
      assert.equal(raid.players.includes(leader), true);
      if (crystal) {
        assert.equal(member.getInventory().contains(Shared.escapeCrystalId()), false);
        assert.equal(party.players.includes(member), false);
      }
      login({ player: member });
      assert.equal(State.raidOf(member), crystal ? null : raid);
      if (!crystal) assert.equal(raid.member(member).ghost, true);
      assert.equal(leaves, crystal ? 1 : 0);
    } finally {
      raid.dispose();
      party.disband();
    }
  }
  const solo = makePlayer('toasolocrystal', 115);
  const party = Parties.createParty(solo);
  const raid = new State.Raid(party, solo);
  const room = new State.Room(raid, { key: 'MAIN_HALL', spawn: { x: 3550, y: 5161, z: 0 } });
  raid.rooms.set(room.key, room);
  raid.roomKey = room.key;
  raid.member(solo).roomKey = room.key;
  raid.area.enter(solo);
  solo.getInventory().setItem(0, new Item(Shared.escapeCrystalId(), 1));
  try {
    raid.area.leave(solo, true);
    assert.equal(raid.over, true);
    assert.equal(party.raid, null);
    login({ player: solo });
    assert.equal(State.raidOf(solo), null);
    assert.equal(solo.getInventory().contains(Shared.escapeCrystalId()), false);
    assert.equal(solo.getLocation().getX(), Shared.LOBBY_RETURN.x);
    assert.equal(solo.getLocation().getY(), Shared.LOBBY_RETURN.y);
  } finally {
    raid.dispose();
    party.disband();
  }
});

function recordStatement(player) {
  player.getDialogueManager = () => ({
    startDialogues: (chain) => chain.getDialogues().get(0).send(player),
  });
}

function wardensReadyUp(t, size) {
  CachePipeline.initialize();
  const Shared = toaApi();
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  const rooms = new Map();
  t.mock.method(Raid, 'registerRoom', (key, RoomClass) => rooms.set(key, RoomClass));
  t.mock.method(Raid, 'onRaidArea', () => {});
  const { api, calls } = recordingApi();
  require('../plugins/minigames/toa/Wardens.TombsOfAmascut')(api);
  const begin = calls.find(({ name, args }) => name === 'onNpcInteraction' && args[0] === 'Osmumten').args[1].Begin;
  let tick = 100;
  Shared.bind({ core: { ...api.core, World: { getProcessCycle: () => tick } }, emitCustomEvent: () => {} });

  const players = Array.from({ length: size }, (_, i) => boardPlayer(`Member${i + 1}`));
  for (const player of players) {
    player.sendMessage = (text) => player.sent.push(['game', text]);
    recordStatement(player);
  }
  const party = Parties.createParty(players[0]);
  for (const player of players.slice(1)) party.addPlayer(player);
  const raid = new Raid.Raid(party, players[0]);
  const room = new (rooms.get('WARDENS_P1'))(raid, Shared.ROOMS.WARDENS_P1);
  // The preceding paths and combat scenery are outside this fixture. Begin still runs the
  // registered interaction, real room start and timer, and statement packet calls.
  Object.assign(room, { ready: new Set(), readyDeadline: -1, wardens: { elidinis: {}, tumeken: {} } });
  raid.rooms.set(room.key, room);
  raid.roomKey = room.key;
  for (const player of players) raid.member(player).roomKey = room.key;
  t.after(() => {
    raid.dispose();
    party.disband();
    toaApi();
  });

  return {
    room, raid, players,
    click(player) { assert.equal(begin({ player }), true); },
    at(cycle) { tick = cycle; room.tick(); },
    results() {
      return players.map((player) => player.sent.splice(0).filter(([kind, , uid]) =>
        kind === 'game' || kind === 'sendTypedMessage' || (kind === 'sendString' && uid === (229 << 16 | 3))));
    },
  };
}

const WARDENS_START = ['game', 'Challenge started: The Wardens.'];
const WARDENS_BOX = 'The challenge will either begin once everyone else in your party is<br>ready or after 2 minutes have passed from the first ready up.';
const WARDENS_WAIT = 'The challenge will begin once everyone else in your party is ready.';
const readyCount = (count, total) => ['game', `${count}/${total} party members are now ready.`];
const readyStatement = (text) => [
  ['sendTypedMessage', 115, text.replaceAll('<br>', ' ')], // mesbox
  ['sendString', text, 229 << 16 | 3],
];

test('Osmumten Begin immediately starts a solo Wardens fight with only the start line', (t) => {
  const wardens = wardensReadyUp(t, 1);
  wardens.click(wardens.players[0]);
  assert.equal(wardens.room.isStarted(), true);
  assert.deepEqual(wardens.results(), [[WARDENS_START]]);
});

test('Wardens party ready-ups announce the count before the new member’s message box', (t) => {
  const wardens = wardensReadyUp(t, 3);
  const [first, second, last] = wardens.players;
  const expected = (i) => wardens.players.map((_, member) =>
    [readyCount(i + 1, 3), ...(member === i ? readyStatement(WARDENS_BOX) : [])]);
  wardens.click(first);
  assert.equal(wardens.room.isStarted(), false);
  const firstResult = wardens.results();

  wardens.click(second);
  assert.equal(wardens.room.isStarted(), false);
  const secondResult = wardens.results();

  wardens.click(first);
  assert.deepEqual([...wardens.room.ready], [first, second], 'Begin again preserves the ready set');
  assert.deepEqual(wardens.results(), [readyStatement(WARDENS_WAIT), [], []]);

  wardens.click(last);
  assert.equal(wardens.room.isStarted(), true);
  assert.deepEqual(wardens.results(), [[WARDENS_START], [WARDENS_START], [WARDENS_START]]);
  assert.deepEqual({ firstResult, secondResult }, { firstResult: expected(0), secondResult: expected(1) });
});

test('Wardens count uses current raid membership and only reaches the Wardens room', (t) => {
  const wardens = wardensReadyUp(t, 4);
  const [left, first, unready, elsewhere] = wardens.players;
  wardens.click(left);
  wardens.results();
  // The earlier readier has since left and the fourth member is still in the Nexus.
  wardens.raid.players = [first, unready, elsewhere];
  wardens.raid.member(elsewhere).roomKey = 'MAIN_HALL';
  wardens.click(first);
  assert.equal(wardens.room.isStarted(), false);
  assert.deepEqual(wardens.results(), [
    [], [readyCount(1, 3), ...readyStatement(WARDENS_BOX)], [readyCount(1, 3)], [],
  ]);
});

test('repeating Osmumten Begin starts the Wardens when the unready member has left', (t) => {
  const wardens = wardensReadyUp(t, 2);
  const [ready, unready] = wardens.players;
  wardens.click(ready);
  assert.equal(wardens.room.isStarted(), false);
  assert.deepEqual(wardens.results(), [[readyCount(1, 2), ...readyStatement(WARDENS_BOX)], [readyCount(1, 2)]]);

  // The raid's leave handler has removed the unready member from the roster.
  wardens.raid.players = wardens.raid.players.filter((player) => player !== unready);
  wardens.click(ready);
  assert.equal(wardens.room.isStarted(), true);
  assert.deepEqual(wardens.results(), [[WARDENS_START], []]);
});

test('the Wardens ready-up timer starts the fight 200 ticks after the first Begin', (t) => {
  const wardens = wardensReadyUp(t, 3);
  const [first, second] = wardens.players;
  wardens.click(first);
  wardens.at(150);
  wardens.click(second);
  wardens.click(first);
  wardens.results();
  wardens.at(299);
  assert.equal(wardens.room.isStarted(), false);
  assert.deepEqual(wardens.results(), [[], [], []]);
  wardens.at(300);
  assert.equal(wardens.room.isStarted(), true);
  assert.deepEqual(wardens.results(), [[WARDENS_START], [WARDENS_START], [WARDENS_START]]);
});

test('On a Diet refuses food, all but the corrupted shark (Wiki)', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const { onADiet } = require('../plugins/minigames/toa/Raid.TombsOfAmascut');
  const player = { getLocation: () => null, getAttribute: () => null, sendMessage() {} };
  const raid = { settings: { isActive: (key) => key === 'ON_A_DIET' }, tally() {}, member: () => ({ failedTasks: new Set() }), failedTasks: new Set(), players: [] };
  t.mock.method(Raid, 'raidOf', () => raid);
  t.mock.method(Shared, 'inTombs', () => true);
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
  const eats = (itemId) => { const event = { player, itemId, allow: true }; onADiet(event); return event.allow; };
  assert.equal(eats(CacheDefinitions.getObjId('shark')), false);
  assert.equal(eats(CacheDefinitions.getObjId('event_corrupted_shark')), true);
});

// ---------------------------------------------------------------------------------------------
// The raid's shared layer: what every room sends through it, and the party and chest boundaries.

const P6_VIEW_DISTANCE = 64;

/** A board player that can stand in a raid: hitpoints, a ghost's transformation, a view distance. */
function raidPlayer(name, { roomKey = 'SCABARAS_PUZZLE', hitpoints = 99 } = {}) {
  const player = boardPlayer(name);
  const distances = [];
  Object.assign(player, {
    roomKey,
    distances,
    getHitpoints: () => hitpoints,
    getInventory: () => ({ contains: () => false, getValidItems: () => [], getFreeSlots: () => 0, adds() {}, delete() {} }),
    getNpcTransformationId: () => -1,
    setNpcTransformationId() {},
    setUntargetable() {},
    setNpcViewDistance(distance) { distances.push(distance); },
    moveTo() {},
    resetAttributes() {},
    getAsPlayer() { return player; },
    isPlayer() { return true; },
    getArea: () => null,
    setArea() {},
    performGraphic() {},
    getCombat: () => ({ reset() {}, getHitQueue: () => ({ addPendingDamage() {} }) }),
    getSkillManager: () => ({ getMaxLevel: () => 99, getCombatLevel: () => 126 }),
  });
  return player;
}

/** A Raid with its members and rooms, off the real prototype and nothing else. */
function raidFixture(t, players, { def = { key: 'SCABARAS_PUZZLE', spawn: { x: 3575, y: 5280, z: 0 } } } = {}) {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  CachePipeline.initialize();
  const events = [];
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: (name, event) => events.push({ name, ...event }) });
  const party = Parties.createParty(players[0]);
  for (const player of players.slice(1)) party.addPlayer(player);
  const raid = new State.Raid(party, players[0]);
  for (const player of players) raid.add(player);
  t.after(() => {
    // Every member's pending tasks go with the raid: a wipe's fade outlives the test that started it
    // otherwise, and runs its revival inside whatever test is on the queue five ticks later.
    for (const each of players) PluginManager.getCoreApi().TaskManager.cancelTasks(each);
    raid.dispose();
    party.disband();
  });
  const room = new State.Room(raid, def);
  raid.rooms.set(room.key, room);
  raid.roomKey = room.key;
  for (const player of players) raid.member(player).roomKey = room.key;
  return { raid, room, party, events, State, Shared };
}

test('a raid widens how far its NPCs are sent, and puts the distance back on leaving', (t) => {
  const player = raidPlayer('raider');
  const { raid } = raidFixture(t, [player]);
  raid.area.postEnter(player);
  assert.deepEqual(player.distances, [P6_VIEW_DISTANCE], 'Zebak is added at 41 tiles and its tail at 50: not the world 15');
  raid.area.postLeave(player, false);
  assert.deepEqual(player.distances, [P6_VIEW_DISTANCE, null], 'the world distance comes back');
});

test('a challenge start zeroes the room counters, marks the client busy and empties the boss bar', (t) => {
  const player = raidPlayer('starter');
  const { room, events, Shared, State } = raidFixture(t, [player]);
  const { TaskManager } = require('../dist/plugins/PluginManager').PluginManager.getCoreApi();
  player.sent.length = 0;
  room.start();
  const varbits = player.sent.filter(([key]) => key === 'sendVarbit').map(([, id, value]) => [id, value]);
  assert.deepEqual(varbits, [
    [Shared.VARBIT.DAMAGE_DONE_CURRENT, 0], [Shared.VARBIT.DAMAGE_TAKEN_CURRENT, 0], [Shared.VARBIT.BUSY, 1],
  ], 'both room counters and the busy flag, in live’s order');
  assert.ok(events.some((event) => event.name === 'boss-hud:reset' && event.player === player), 'hpbar_hud is emptied');
  TaskManager.process();
  TaskManager.process();
  assert.deepEqual(player.sent.filter(([key]) => key === 'sendVarbit').map(([, id, value]) => [id, value]).at(-1),
    [Shared.VARBIT.BUSY, 0], 'and busy clears a tick later');
  assert.equal(State.STAGE.STARTED, room.stage);
});

test('the challenge’s damage counters count from its own start, beside the raid’s totals', (t) => {
  const { raid, room, npc, player, sent, hooks, attack, land, Shared } = creditFixture(t, { hitpoints: 500 });
  const member = raid.member(player);
  // Live, Ba-Ba at 314: the room counter 0 -> 56 -> 58 while the total goes 815 -> 871 -> 873.
  member.damageDone = 815;
  member.damageTaken = 40;
  room.start();
  sent.length = 0;
  land(attack(56));
  land(attack(2));
  hooks['combat:damage-applied']({ target: player, hit: { getHealthLost: () => 7, getSource: () => npc } });
  const values = (id) => sent.filter(([key, varbit]) => key === 'sendVarbit' && varbit === id).map(([, , value]) => value);
  assert.deepEqual(values(Shared.VARBIT.DAMAGE_DONE), [871, 873], 'the raid’s total keeps counting');
  assert.deepEqual(values(Shared.VARBIT.DAMAGE_DONE_CURRENT), [56, 58], 'the challenge’s counter starts from 0, not from the total');
  assert.deepEqual(values(Shared.VARBIT.DAMAGE_TAKEN), [47]);
  assert.deepEqual(values(Shared.VARBIT.DAMAGE_TAKEN_CURRENT), [7]);
});

test('the client’s raid clock (6580) holds at 0 until the first path, counts from it and keeps sending the frozen total', (t) => {
  const player = raidPlayer('clocker');
  const { raid, Shared } = raidFixture(t, [player]);
  const { PluginManager: PM } = require('../dist/plugins/PluginManager');
  let cycle = 70;
  Shared.bind({ core: { ...PM.getCoreApi(), World: { getProcessCycle: () => cycle } }, emitCustomEvent: () => {} });
  player.sent.length = 0;
  const clock = () => player.sent.filter(([key]) => key === 'sendClientScript').map(([, id, ...args]) => [id, ...args]);
  const kicked = () => player.sent.filter(([key, id]) => key === 'sendVarbit' && id === Shared.VARBIT.KICKED_FROM_RAID).map(([, , value]) => value);
  // Live: entered at 64, [0, true] from 70 to 80, the timer and 3211 at 84, the clock 4 at 88.
  raid.tickClock();
  assert.deepEqual(clock(), [[Shared.SCRIPT.HUD_TIMER, 0, 1]], 'held at 0, flag set, before the first path');
  assert.deepEqual(kicked(), [], 'TOA_KICKED_FROM_RAID waits for the timer, not the entry');
  cycle = 84;
  raid.startTimer();
  assert.deepEqual(kicked(), [1], '3211 goes to 1 as the timer starts');
  raid.startTimer();
  assert.equal(raid.startCycle, 84, 'and only the first path starts it');
  assert.deepEqual(kicked(), [1], 'once');
  cycle = 88;
  raid.tickClock();
  assert.deepEqual(clock().at(-1), [Shared.SCRIPT.HUD_TIMER, 4, 0], 'counting from the timer’s start, as live’s 4 at 88');
  // The completion freezes the clock on the same base: 3214 = 3298 - 84 in the capture.
  cycle = 129;
  raid.setCompletion();
  assert.equal(raid.totalTicks, 45, 'the total counts from the first path, not from the entry');
  raid.tickClock();
  assert.deepEqual(clock().at(-1), [Shared.SCRIPT.HUD_TIMER, 45, 1], 'the finished run’s total, frozen');
  // Live sends [3214, true] on every tick from 3298 to 3357: 55 sends, not one.
  cycle = 200;
  for (let i = 0; i < 3; i++) raid.tickClock();
  assert.deepEqual(clock().slice(-3), Array(3).fill([Shared.SCRIPT.HUD_TIMER, 45, 1]),
    'and it keeps sending on every tick until the party leaves, as live’s 55 sends do');
});

test('room and completion durations print whole seconds, as rev 243 does', (t) => {
  const player = raidPlayer('timer');
  const { room, Shared } = raidFixture(t, [player], { def: { key: 'SCABARAS_PUZZLE', puzzle: true, path: 'SCABARAS', spawn: { x: 3575, y: 5280, z: 0 } } });
  const hundredths = t.mock.method(Shared, 'formatTicksHundredths', () => {
    throw new Error('hundredths');
  });
  room.startCycle = 0;
  const { PluginManager: PM2 } = require('../dist/plugins/PluginManager');
  Shared.bind({ core: { ...PM2.getCoreApi(), World: { getProcessCycle: () => 120 } }, emitCustomEvent: () => {} });
  room.complete();
  assert.equal(hundredths.mock.callCount(), 0, 'no hundredths formatter is reached');
  assert.ok(player.messages.some((message) => message === 'Challenge complete: Path of Scabaras. Duration: <col=ef1020>1:12</col>. Total: <col=ef1020>1:12</col>'),
    'm:ss');
});

test('a coloured line is a client highlight tag, not a hard-coded colour id', () => {
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  assert.equal(Shared.highlight('gre', 'Your party beat it!'), '@mes_hl_gre@Your party beat it!');
  assert.equal(Shared.highlight('red'), '@mes_hl_red@');
});

test('each raid NPC gets live’s health bar, at the width its cache definition gives it', () => {
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const bars = new Map([
    ['HET_SEAL', { id: 10, width: 100 }], ['CRONDIS_PALM', { id: 11, width: 120 }],
    ['AKKHA_SHADOW', { id: 12, width: 70 }], ['KEPHRI_SHIELDED', { id: 13, width: 140 }],
    ['KEPHRI_OVERLORD', { id: 17, width: 60 }], ['AKKHA', { id: 19, width: 100 }],
    ['ZEBAK', { id: 20, width: 120 }], ['KEPHRI_ENRAGED', { id: 21, width: 140 }],
    ['WARDENS', { id: 36, width: 100 }], ['WARDENS_OBELISK', { id: 20, width: 120 }],
    ['WARDENS_ELIDINIS', { id: 38, width: 140 }], ['WARDENS_EXPOSED', { id: 21, width: 140 }],
  ]);
  for (const [key, bar] of bars) {
    assert.deepEqual(Shared.HEALTH_BAR[key], bar, key);
    let applied = null;
    Shared.setHealthBar({ setHealthBar: (value) => { applied = value; } }, Shared.HEALTH_BAR[key]);
    assert.deepEqual(applied, bar, `${key} is sent with its definition's width`);
  }
});

test("a clicked object's player turns to it, so the click is not left facing the walk", () => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const core = PluginManager.getCoreApi();
  Shared.bind({ core });
  const handlers = [];
  Shared.onObject({ onObjectInteraction: (handler) => handlers.push(handler) }, 'Continue', () => true);
  const faced = [];
  const player = {
    location: new core.Location(3582, 5278, 0),
    getLocation() { return this.location; },
    forcePositionToFace: (tile) => { faced.push([tile.getX(), tile.getY()]); return player; },
  };
  const tile = new core.Location(3582, 5279, 0);
  const object = { getLocation: () => tile };
  const event = { player, object, clickType: 2, definition: { getName: () => 'Continue', getInteractions: () => ['Continue'] } };
  handlers[0](event);
  assert.deepEqual(faced, [[3582, 5279]], 'the click turns the player to the object, not to its last walk step');
  assert.equal(event.handled, true);
  core.TaskManager.process();
  assert.deepEqual(faced, [[3582, 5279], [3582, 5279]], 'and once more on the next tick, the player still standing on the click’s tile');
  core.TaskManager.process();
  core.TaskManager.process();
  assert.equal(faced.length, 2, 'the turn is the click and the tick after it, and nothing more');
});

test("the funnel's turn is ToA's alone: no angle for a click it does not answer, nor for one that places the player", () => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const core = PluginManager.getCoreApi();
  Shared.bind({ core });
  const turned = [];
  const makePlayer = (x, y, z) => ({
    location: new core.Location(x, y, z),
    getLocation() { return this.location; },
    forcePositionToFace: (tile) => { turned.push([tile.getX(), tile.getY()]); return this; },
  });
  const barrier = { getLocation: () => new core.Location(3796, 5281, 0) };
  const click = (player, name = 'Exit') => ({
    player, object: barrier, clickType: 2,
    definition: { getName: () => name, getInteractions: () => [name] },
  });

  // The names are generic: another plugin's "Exit", outside the tombs, keeps its own visit.
  const decliners = [];
  Shared.onObject({ onObjectInteraction: (handler) => decliners.push(handler) }, 'Exit', () => false);
  const elsewhere = makePlayer(2827, 10064, 2);
  const theirs = click(elsewhere);
  decliners[0](theirs);
  assert.equal(turned.length, 0, 'no turn towards an object ToA does not own');
  assert.notEqual(theirs.handled, true, 'and the click is still the other handler’s');
  core.TaskManager.process();
  assert.equal(turned.length, 0, 'nor one a tick later');

  // A handler that places the player by hand - the barrier's own walk - keeps the facing it cleared.
  const crossers = [];
  Shared.onObject({ onObjectInteraction: (handler) => crossers.push(handler) }, 'Barrier', (event) => {
    event.player.location = new core.Location(3797, 5281, 0);
    event.player.setPositionToFace?.(null);
    return true;
  });
  const raider = makePlayer(3795, 5281, 0);
  crossers[0](click(raider, 'Barrier'));
  assert.equal(turned.length, 1, 'the click itself faces the barrier');
  core.TaskManager.process();
  assert.equal(turned.length, 1, 'a turn from the far tile would point back the way they crossed');
});

test("the Akkha arena's entry lands on the one tile live uses", () => {
  const { ROOMS } = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  assert.deepEqual({ ...ROOMS.HET_BOSS.spawn, spread: ROOMS.HET_BOSS.spread },
    { x: 3696, y: 5407, z: 1, spread: { x: 0, y: 0 } },
    'live teleports the party to (3696,5407) and nowhere else, so no spread moves them off it');
});

test('a positioned sound goes out at its tile, with the capture’s range and delay', () => {
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const { PluginManager: PM3 } = require('../dist/plugins/PluginManager');
  Shared.bind({ core: PM3.getCoreApi() });
  const player = boardPlayer('listener');
  Shared.soundAt(player, 6561, { x: 3541, y: 5285, z: 0 }, { range: 5 });
  Shared.soundAt(player, 4459, { x: 3541, y: 5285, z: 0 }, { range: 3, delay: 155 });
  const sent = player.sent.filter(([key]) => key === 'sendAreaSound');
  assert.deepEqual(sent, [
    ['sendAreaSound', 6561, 3541, 5285, 0, 1, 0, 5],
    ['sendAreaSound', 4459, 3541, 5285, 0, 1, 155, 3],
  ]);
  const other = boardPlayer('other');
  Shared.areaSound({ players: [player, other] }, 6561, { x: 3541, y: 5285, z: 0 }, { range: 5 });
  assert.equal(other.sent.filter(([key]) => key === 'sendAreaSound').length, 1, 'the whole party hears it');
});

test('a projectile can start part-way along its tile, as live’s progress field does', () => {
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const sent = [];
  class FakeProjectile {
    constructor(...args) { this.args = args; }
    withAngle(angle) { this.angle = angle; return this; }
    withProgress(progress) { this.progress = progress; return this; }
    sendProjectile() { sent.push(this); }
  }
  FakeProjectile.centreOf = (entity) => entity.getLocation();
  const { PluginManager: PM4 } = require('../dist/plugins/PluginManager');
  Shared.bind({ core: { ...PM4.getCoreApi(), Projectile: FakeProjectile } });
  const from = { getLocation: () => ({ getX: () => 3544, getY: () => 5408, getZ: () => 0, getDistance: () => 0 }) };
  const tile = { x: 3550, y: 5408, z: 0 };
  Shared.tileProjectile(null, from, tile, 1481, { progress: 0 });
  Shared.tileProjectile(null, from, tile, 2165, { progress: 96 });
  Shared.tileProjectile(null, from, tile, 2152);
  assert.deepEqual(sent.map((projectile) => projectile.progress), [0, 96, 64], 'a fireball’s rise at 0, an egg at 96, a straight shot at the engine’s 64');
});

test('entering the tombs closes the party overlay; only the way back reopens it', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Lobby = require('../plugins/minigames/toa/Lobby.TombsOfAmascut');
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Shared = toaApi();
  CachePipeline.initialize();
  const objects = [];
  const noop = () => {};
  const api = new Proxy({ core: PluginManager.getCoreApi(), emitCustomEvent: noop }, {
    get: (target, key) => key in target ? target[key]
      : key === 'onObjectInteraction' ? (handler) => objects.push(handler) : noop,
  });
  let started = null;
  const begin = t.mock.method(State, 'begin', () => started);
  t.after(() => toaApi());
  Lobby(api);
  const player = Object.assign(raidPlayer('entrant'), { where: IN_LOBBY });
  player.getAttribute = ((original) => (key) => (key === 'toa:entry-warned' ? 1 : original(key)))(player.getAttribute);
  const party = Parties.createParty(player);
  t.after(() => party.disband());
  t.mock.method(Shared, 'inLobby', () => true);
  const entry = {
    player, location: { getX: () => IN_LOBBY.x, getY: () => IN_LOBBY.y, getZ: () => 0 },
    definition: { getName: () => 'Entry', getInteractions: () => ['Enter'] }, clickType: 1,
  };
  const closed = () => player.sent.some(([key, uid]) => key === 'closeSubInterface' && uid === Shared.OVERLAY_HUD_UID);
  for (const handler of objects) handler(entry);
  assert.equal(begin.mock.callCount(), 1, 'the entry ran');
  assert.ok(!closed(), 'a start the raid refused leaves the player in the lobby, overlay and all');
  started = { add() {}, enterRoom() {}, room: null };
  for (const handler of objects) handler({ ...entry, handled: false });
  assert.equal(begin.mock.callCount(), 2);
  assert.ok(closed(), 'the party overlay (773) is the lobby’s and closes on the way in');
});

test('after a completion the party stays listed, and nobody walks back into the finished raid', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Lobby = require('../plugins/minigames/toa/Lobby.TombsOfAmascut');
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Shared = toaApi();
  CachePipeline.initialize();
  const objects = [];
  const noop = () => {};
  const api = new Proxy({ core: PluginManager.getCoreApi(), emitCustomEvent: noop }, {
    get: (target, key) => key in target ? target[key]
      : key === 'onObjectInteraction' ? (handler) => objects.push(handler) : noop,
  });
  const begin = t.mock.method(State, 'begin', () => null);
  t.after(() => toaApi());
  Lobby(api);
  t.mock.method(Shared, 'inLobby', () => true);
  const warned = (player) => {
    player.getAttribute = ((original) => (key) => (key === 'toa:entry-warned' ? 1 : original(key)))(player.getAttribute);
    return player;
  };
  const leaver = warned(Object.assign(raidPlayer('leaver'), { where: IN_LOBBY }));
  const looter = warned(raidPlayer('looter'));
  const party = Parties.createParty(leaver);
  party.addPlayer(looter);
  t.after(() => party.disband());
  const raid = new State.Raid(party, leaver);
  raid.totalTicks = 1000;
  raid.leave(leaver, { teleport: false, completed: true });
  assert.equal(party.raid, raid, 'the raid stays the party’s while somebody is still in the vault');
  const statements = t.mock.method(Shared, 'statement', noop);
  const add = t.mock.method(raid, 'add');
  const entry = {
    player: leaver, location: { getX: () => IN_LOBBY.x, getY: () => IN_LOBBY.y, getZ: () => 0 },
    definition: { getName: () => 'Entry', getInteractions: () => ['Enter'] }, clickType: 1,
  };
  for (const handler of objects) handler(entry);
  assert.equal(add.mock.callCount(), 0, 'the entrance does not put a departed raider back in the finished raid');
  assert.equal(begin.mock.callCount(), 0, 'nor start another run while a teammate is still inside');
  assert.equal(statements.mock.callCount(), 1, 'it says why instead');
  raid.leave(looter, { teleport: false, completed: true });
  assert.equal(party.raid, null, 'the last one out ends the raid');
  assert.ok(Parties.listed(party), 'and the party is still on the board, as live’s row at 3374');
  assert.deepEqual(party.players, [leaver, looter]);
});

test('a completed run keeps the party; an abandon clears it', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  CachePipeline.initialize();
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
  for (const completed of [true, false]) {
    const player = raidPlayer(completed ? 'finished' : 'abandoning');
    const party = Parties.createParty(player);
    const raid = new State.Raid(party, player);
    assert.equal(PartyStatus(player), 1, 'in a party');
    if (completed) raid.totalTicks = 500;
    player.sent.length = 0;
    raid.leave(player, { teleport: false, completed });
    assert.equal(Parties.listed(party), completed, completed ? 'still on the board' : 'off the board');
    if (completed) {
      assert.deepEqual(party.players, [player], 'the party outlives a completed run');
      assert.ok(!player.sent.some(([key, id, value]) => key === 'sendVarbit' && id === Shared.VARBIT.PARTY_STATUS && value === 0),
        'and its status never goes back to 0');
      assert.equal(raid.lobby.raid, null, 'the raid itself is over');
    } else {
      assert.deepEqual(party.players, [], 'an abandoned run clears the party');
      assert.ok(player.sent.some(([key, id, value]) => key === 'sendVarbit' && id === Shared.VARBIT.PARTY_STATUS && value === 0));
    }
    // Both exits write live's four: 3211, the two totals and the controller. The room counters
    // (14374/14375) are left for the next challenge start, as live leaves them.
    for (const [id, value] of [[Shared.VARBIT.KICKED_FROM_RAID, 0], [Shared.VARBIT.DAMAGE_DONE, 0],
      [Shared.VARBIT.DAMAGE_TAKEN, 0]]) {
      assert.ok(player.sent.some(([key, sent, sentValue]) => key === 'sendVarbit' && sent === id && sentValue === value), `${id} -> ${value}`);
    }
    for (const id of [Shared.VARBIT.DAMAGE_DONE_CURRENT, Shared.VARBIT.DAMAGE_TAKEN_CURRENT]) {
      assert.ok(!player.sent.some(([key, sent]) => key === 'sendVarbit' && sent === id),
        `${id} is not written on the way out`);
    }
    assert.ok(player.sent.some(([key, id, value]) => key === 'sendConfig' && id === Shared.VARP.MYCONTROLLER && value === -1),
      'the raid controller varp goes to -1');
    raid.dispose();
    party.disband();
  }
});

function PartyStatus(player) {
  const { VARBIT } = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const sent = player.sent.filter(([key, id]) => key === 'sendVarbit' && id === VARBIT.PARTY_STATUS);
  return sent.length === 0 ? 1 : sent.at(-1)[2];
}

test('abandoning a raid shows the warning box, waits for its continue, and only then asks', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');
  const Raid = require('../plugins/minigames/toa/Raid.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  CachePipeline.initialize();
  const core = PluginManager.getCoreApi();
  const objects = [];
  Shared.bind({ core, emitCustomEvent: () => {} });
  const prompts = [];
  const customs = new Map();
  const api = new Proxy({
    core,
    onObjectInteraction: (handler) => objects.push(handler),
    onCustomEvent: (name, handler) => customs.set(name, handler),
    sendMultiChatboxPrompt: (player, title, ...pairs) => {
      prompts.push({ player, title, pairs });
      return MultiChatboxPrompt.showPrompt('TombsOfAmascut', player, title, pairs);
    },
  }, { get: (target, key) => target[key] ?? (() => {}) });
  Raid(api);
  const player = raidPlayer('leaver');
  // As the real DialogueManager: opening a chain sends its first entry.
  let chain = null;
  player.getDialogueManager = () => ({
    startDialogues: (builder) => {
      chain = builder;
      [...builder.getDialogues().values()][0].send(player);
    },
  });
  const left = [];
  t.mock.method(State, 'raidOf', () => ({
    players: [player], member: () => ({ ghost: false }), roomFor: () => null,
    leave: (who, options) => left.push(options),
  }));
  t.mock.method(Shared, 'inTombs', () => true);
  const event = { player, objectId: 45844, definition: { getName: () => 'Exit', getInteractions: () => ['Exit'] }, clickType: 1 };
  for (const handler of objects) handler(event);
  assert.equal(event.handled, true, 'the exit handler took the click');

  // What the player sees first: held, then the warning in messagebox 229 with its continue.
  assert.deepEqual(player.sent[0], ['sendVarbit', Shared.VARBIT.BUSY, 1], 'busy 1 with the box, as live at 562');
  const warning = player.sent.find(([key, text, uid]) => key === 'sendString' && uid === ((229 << 16) | 3));
  assert.ok(warning && warning[1].includes('<col=ad2800>abandon the raid</col>')
    && warning[1].includes('<col=ad2800>will not</col>'), 'the box carries live’s warning with its emphasis');
  assert.ok(player.sent.some(([key, text, uid]) => key === 'sendString' && text === 'Click here to continue' && uid === ((229 << 16) | 4)),
    'and its "Click here to continue"');
  assert.ok(!player.sent.some(([key, id]) => key === 'sendChatboxInterface' && id === 219),
    'the menu is not opened over the box: a multi prompt resets the chain and the warning would never show');
  assert.deepEqual(player.messages, [], 'and it is no longer a chat line');

  // The continue click, as the manager's next step: the two-option menu opens - after the box,
  // never over it - and the box closing (the core's interface:closed for 229) releases the player.
  const released = () => player.sent.some(([key, id, value]) => key === 'sendVarbit' && id === Shared.VARBIT.BUSY && value === 0);
  [...chain.getDialogues().values()][1].send(player);
  assert.ok(player.sent.some(([key, id]) => key === 'sendChatboxInterface' && id === 219), 'chatmenu 219 opens on the continue');
  assert.ok(!released(), 'busy holds until the box has actually closed');
  customs.get('interface:closed')({ player, interfaceId: 229 });
  assert.ok(released(), 'the player is released as the box goes');
  assert.deepEqual(player.sent.find(([key, id]) => key === 'sendClientScript' && id === 58).slice(2),
    ['Abandon the raid?', 'Yes, abandon the raid.|No, I want to stay.'], 'with live’s title and both options');

  // Choosing to abandon: live’s line, and the way out.
  const [abandon] = prompts;
  assert.equal(abandon.title, 'Abandon the raid?');
  abandon.pairs[1]();
  assert.deepEqual(player.messages, ['You abandon the raid and leave the Tombs of Amascut.']);
  assert.equal(left.length, 1, 'and the raid is left');

  // Walking away from the box instead of continuing: the chain never reaches its action, and the
  // close alone must bring busy down, once.
  player.sent.length = 0;
  for (const handler of objects) handler({ ...event, handled: false });
  assert.deepEqual(player.sent[0], ['sendVarbit', Shared.VARBIT.BUSY, 1]);
  customs.get('interface:closed')({ player, interfaceId: 229 });
  customs.get('interface:closed')({ player, interfaceId: 229 });
  assert.equal(player.sent.filter(([key, id, value]) => key === 'sendVarbit' && id === Shared.VARBIT.BUSY && value === 0).length, 1,
    'a box walked away from still releases the player');
});

/** The proxy api these unit files register through, with every handler kept by name. */
function handlerApi(extra = {}) {
  const handlers = { custom: new Map(), objects: [], npcs: [], buttons: new Map() };
  const noop = () => {};
  const api = new Proxy({ ...extra }, {
    get: (target, key) => {
      if (key in target) return target[key];
      if (key === 'onCustomEvent') return (name, handler) => handlers.custom.set(name, handler);
      if (key === 'onObjectInteraction') return (...args) => handlers.objects.push(args.length === 1 ? args[0] : args);
      if (key === 'onNpcInteraction') return (name, options) => handlers.npcs.push([name, options]);
      if (key === 'onInterfaceActionButton') return (uid, handler) => handlers.buttons.set(uid, handler);
      return noop;
    },
  });
  return { api, handlers };
}

test('the reward chest sends only its filled slots, opens its lid, and announces what it held', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Rewards = require('../plugins/minigames/toa/Rewards.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  CachePipeline.initialize();
  const events = [];
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: (name, event) => events.push({ name, ...event }) });
  const { api, handlers } = handlerApi({ core: PluginManager.getCoreApi(), emitCustomEvent: (name, event) => events.push({ name, ...event }) });
  Rewards(api);
  const player = raidPlayer('looter');
  player.setAttribute('toa:loot', [{ id: 1615, amount: 46 }, { id: 1603, amount: 188 }]);
  const set = [];
  const room = {
    key: 'REWARD', destroyed: false,
    setObject: (...args) => set.push(args),
    objectAt: () => ({ getId: () => 29994 }),
    lootTaken() {},
    roomPlayers: () => [player],
  };
  t.mock.method(State, 'raidOf', () => ({ players: [player], roomFor: () => room, area: null, chestSlots: new Map([[player, 0]]) }));
  const object = { getId: () => 29994, getLocation: () => ({ getX: () => 3686, getY: () => 5145, getZ: () => 0 }), getType: () => 10, getFace: () => 1 };
  t.mock.method(Shared, 'later', (key, ticks, action) => action()); // the lid is a tick after the reach
  player.sent.length = 0;
  for (const handler of handlers.objects) handler({ player, objectId: 29994, object, clickTarget: 'object' });
  const inventory = player.sent.find(([key, id]) => key === 'sendInventory' && id === 811);
  assert.deepEqual(inventory, ['sendInventory', 811, 2, [{ id: 1615, amount: 46 }, { id: 1603, amount: 188 }]],
    'the two filled slots, as live’s update_inv_full carries them');
  assert.ok(player.sent.some(([key, script, ...args]) => key === 'sendClientScript' && script === 2524 && args[0] === -1),
    'toplevel_mainmodal_open before the interface');
  assert.ok(player.sent.some(([key, sound, volume, delay]) => key === 'sendSound' && sound === 52 && volume === 1 && delay === 20),
    'chest_open, 20 cycles late');
  assert.deepEqual(set[0], [44788, { x: 3686, y: 5145, z: 0 }, 10, 1], 'the open chest loc');
  assert.ok(player.sent.some(([key, id, value]) => key === 'sendConfig' && id === 3606 && value === 0),
    'TOA_PERSONAL_CONTRIBUTION back to 0');
  const announced = events.filter((event) => event.name === 'drops:received');
  assert.deepEqual(announced.map((event) => event.drops), [[{ itemId: 1615, amount: 46 }, { itemId: 1603, amount: 188 }]],
    'the Valuable drop lines are the generic notification plugin’s, handed the stacks');

  // Closed and opened again (a partial take, or the lobby's niche later): the lines went out once.
  handlers.custom.get('interface:closed')({ player, interfaceId: Shared.INTERFACE.LOOT });
  assert.deepEqual(set.at(-1), [29994, { x: 3686, y: 5145, z: 0 }, 10, 1], 'the lid goes back as the loot closes');
  for (const handler of handlers.objects) handler({ player, objectId: 29994, object, clickTarget: 'object' });
  assert.equal(events.filter((event) => event.name === 'drops:received').length, 1, 'a reopened chest announces nothing again');
  handlers.custom.get('interface:closed')({ player, interfaceId: Shared.INTERFACE.LOOT });

  // An emptied chest says so and keeps its lid shut: no loot interface would ever close it.
  player.setAttribute('toa:loot', []);
  set.length = 0;
  player.sent.length = 0;
  for (const handler of handlers.objects) handler({ player, objectId: 29994, object, clickTarget: 'object' });
  assert.deepEqual(set, [], 'no open chest loc on an empty chest');
  assert.ok(!player.sent.some(([key, sound]) => key === 'sendSound' && sound === 52), 'and no lid sound');
  assert.ok(!player.sent.some(([key, id]) => key === 'sendConfig' && id === 3606), 'nor a contribution reset');
});

test('a boss’s book and trophy are dropped by the room alone, not by the NPC table as well', () => {
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  Shared.bind({ core: require('../dist/plugins/PluginManager').PluginManager.getCoreApi() });
  const room = { key: 'APMEKEN_BOSS' };
  const event = {
    npc: { __toaRoom: room },
    drops: [{ itemId: 27304, amount: 1 }, { itemId: 27221, amount: 1 }, { itemId: 526, amount: 1 }],
  };
  State.suppressBossTableDrops(event);
  assert.deepEqual(event.drops, [{ itemId: 526, amount: 1 }], 'Apmeken’s capture and the Big banana are the room’s');
  const notRaid = { npc: {}, drops: [{ itemId: 27304, amount: 1 }] };
  State.suppressBossTableDrops(notRaid);
  assert.equal(notRaid.drops.length, 1, 'an NPC outside a raid keeps its table');
});

test('the helpful spirit offers its packs on one click: the first meeting’s box, then the packs on its continue', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Nexus = require('../plugins/minigames/toa/Nexus.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  CachePipeline.initialize();
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
  const rooms = new Map();
  t.mock.method(State, 'registerRoom', (key, Room) => rooms.set(key, Room));
  const { api, handlers } = handlerApi({ core: PluginManager.getCoreApi() });
  Nexus(api);
  const room = new (rooms.get('MAIN_HALL'))({ area: null, original: new Set(['claimant']) }, { key: 'MAIN_HALL', spawn: { x: 3550, y: 5161, z: 0 } });
  room.packs = [[[1, 1]], [[2, 1]], [[3, 1]]];
  const player = raidPlayer('claimant');
  const raid = { players: [player], member: (who) => { const member = { canClaimSupplies: true }; raid.members.set(who, member); return member; }, members: new Map(), area: null };
  t.mock.method(State, 'roomOf', () => room);
  t.mock.method(State, 'raidOf', () => raid);
  const claim = handlers.npcs.find(([name]) => name === 'Helpful Spirit')[1].Claim;
  // As the real DialogueManager: opening a chain sends its first entry.
  let chain = null;
  player.getDialogueManager = () => ({
    startDialogues: (builder) => {
      chain = builder;
      [...builder.getDialogues().values()][0].send(player);
    },
  });
  const packs = () => player.sent.filter(([key, id]) => key === 'sendInterface' && id === 777).length;
  // The first meeting (public captures: the click, ITT_MET_TRADER and the box, the packs on its continue).
  player.sent.length = 0;
  claim({ player });
  assert.ok(player.sent.some(([key, id, value]) => key === 'sendVarbit' && id === Shared.VARBIT.MET_TRADER && value === 1),
    'ITT_MET_TRADER goes to 1 with the box');
  assert.ok(player.sent.some(([key, text]) => key === 'sendString' && /looks at you without saying a word/.test(text)), 'the spirit’s line');
  assert.equal(packs(), 0, 'not over the box');
  [...chain.getDialogues().values()][1].send(player);
  assert.equal(packs(), 1, 'the packs open on the box’s continue - no second click on the spirit');
  // Met already (rev 243, ticks 1179-1180): the click opens them, with no box.
  chain = null;
  player.sent.length = 0;
  claim({ player });
  assert.equal(chain, null, 'no box once met');
  assert.equal(packs(), 1, 'the packs open at once');
});

test('the nexus deposit pot stands where live puts it', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Nexus = require('../plugins/minigames/toa/Nexus.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  CachePipeline.initialize();
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
  const rooms = new Map();
  t.mock.method(State, 'registerRoom', (key, Room) => rooms.set(key, Room));
  const { api } = handlerApi({ core: PluginManager.getCoreApi() });
  Nexus(api);
  const set = [];
  const room = new (rooms.get('MAIN_HALL'))({ area: null, original: new Set(['claimant']) }, { key: 'MAIN_HALL', spawn: { x: 3550, y: 5161, z: 0 } });
  Object.assign(room, {
    eligibleForSupplies: new Set(),
    raid: { original: new Set(['claimant']), settings: { supplyFactor: () => 1, raidLevel: 355, isActive: () => false } },
    setObject: (...args) => set.push(args),
    spawn: () => ({ getMovementQueue: () => ({ setBlockMovement() {} }) }),
  });
  room.offerSupplies();
  assert.deepEqual(set[0].slice(1), [{ x: 3547, y: 5154, z: 0 }, 10, 2], 'toa_pottery_bankdeposit, shape 10 turned twice');
  assert.equal(set[0][0], Shared.core().ObjectIdentifiers.DEPOSIT_POT);
});

test('a solo death says nothing about respawning; a wipe’s attempts line is ef1020', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  CachePipeline.initialize();
  const solo = raidPlayer('lonely');
  const { raid, room } = raidFixture(t, [solo]);
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
  room.stage = 'started';
  room.challengePlayers = () => [solo];
  solo.sent.length = 0;
  raid.onPlayerDied(solo);
  assert.deepEqual(solo.messages, ['You have died. Total deaths: <col=ff0000>1</col>.'],
    'no "You will respawn" line in solo (live sends it only when a teammate stands)');

  const first = raidPlayer('first');
  const second = raidPlayer('second');
  const pair = raidFixture(t, [first, second]);
  pair.room.stage = 'started';
  // The line is about the room's fight: a teammate still standing in it keeps it.
  pair.room.challengePlayers = () => [first, second];
  first.sent.length = 0;
  pair.raid.onPlayerDied(first);
  assert.ok(first.messages.some((message) => message.includes('You will respawn when your party')), 'the party line when someone else stands');

  // A wipe: nobody in the room is left standing, so an attempt is spent.
  const fallen = [raidPlayer('fallen1', { hitpoints: 0 }), raidPlayer('fallen2', { hitpoints: 0 })];
  const wipe = raidFixture(t, fallen);
  wipe.room.stage = 'started';
  wipe.raid.teamDeaths = 0;
  wipe.raid.permittedTeamDeaths = 3;
  for (const player of fallen) player.messages.length = 0;
  wipe.raid.checkTeamWipe(wipe.room);
  assert.ok(fallen[0].messages.some((message) => message === 'Your party failed to complete the challenge. You have <col=ef1020>2</col> attempts remaining...'),
    'ef1020, not red (live’s first wipe says 2 of 3 left)');
});

test('crossing a barrier is a walk with the face reset, not a run facing back at it', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const core = PluginManager.getCoreApi();
  CachePipeline.initialize();
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  Shared.bind({ core });
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel), new core.Location(3795, 5281, 0));
  player.setIndex(1301);
  player.setUsername('crossing');
  player.setNeedsPlacement(false);
  player.setRegistered(true);
  // The click faces the barrier's tile, and live carries that as `facing type=reset`, not an angle.
  player.setPositionToFace(new core.Location(3796, 5281, 0));
  t.after(() => player.setRegistered(false));
  State.walkThrough(player, { getLocation: () => new core.Location(3796, 5281, 0) });
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3797, 5281], 'the far tile, both steps taken at once');
  assert.equal(player.isNeedsPlacement(), false, 'no placement: that is what the encoder sends as a teleport');
  assert.equal(player.getTemporaryMovementType(), 1, 'live reads the two-tile move as a walk');
  assert.equal(player.getWalkingDirection(), core.Direction.fromDeltas(1, 0), 'a walk step, which is the movement type the update block carries');
  assert.equal(player.getRunningDirection().getId(), -1, 'and no run step beside it');
  assert.equal(player.getPositionToFace(), null, 'the click’s face is cleared, so the block carries no backwards angle');
});

test('crossing through the funnel keeps that cleared face, on the crossing tick and the one after', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const core = PluginManager.getCoreApi();
  CachePipeline.initialize();
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  Shared.bind({ core });
  // The real funnel, as the click arrives: it faces the object, then the barrier's own walk runs.
  const handlers = [];
  Shared.onObject({ onObjectInteraction: (handler) => handlers.push(handler) }, 'Barrier', (event) => {
    State.walkThrough(event.player, event.object);
    return true;
  });
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel), new core.Location(3795, 5281, 0));
  player.setIndex(1302);
  player.setUsername('crosser');
  player.setNeedsPlacement(false);
  player.setRegistered(true);
  t.after(() => player.setRegistered(false));
  handlers[0]({
    player, object: { getLocation: () => new core.Location(3796, 5281, 0) }, clickType: 2,
    definition: { getName: () => 'Barrier', getInteractions: () => ['Pass'] },
  });
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3797, 5281]);
  assert.equal(player.getPositionToFace(), null, 'the crossing tick carries no angle');
  core.TaskManager.process();
  assert.equal(player.getPositionToFace(), null, 'and the funnel does not put one back on the tick after it');
});

// ---------------------------------------------------------------------------------------------
// Round 2: points credited where they land, the completion's order, and the core seams ToA needs.

/**
 * A raid's damage as the client sees it: a real player, a real NPC and the raid's own hook. `attack`
 * is what core fires when the attack is queued (`onPlayerDealtDamage`, with the PendingHit), `land`
 * is the impact: the PendingHit's own parts through the target's hit queue, so HitQueue ->
 * decrementHealth -> onApplied is the path the credit takes.
 */
function creditFixture(t, { hitpoints = 500, points = 1 } = {}) {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { NPC } = require('../dist/game/entity/impl/npc/NPC');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  const core = PluginManager.getCoreApi();
  CachePipeline.initialize();
  new NpcDefinitionLoader().load();
  Shared.bind({ core, emitCustomEvent: () => {} });
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel), new core.Location(3544, 5408, 0));
  player.setIndex(9001);
  player.setUsername('toahitter');
  player.setRegistered(true);
  player.setNeedsPlacement(false);
  player.setHitpoints(99);
  const sent = [];
  const sender = new Proxy({}, {
    get: (target, key) => target[key] ?? ((...args) => { sent.push([key, ...args]); return sender; }),
  });
  player.getPacketSender = () => sender;
  const party = Parties.createParty(player);
  const raid = new State.Raid(party, player);
  raid.add(player);
  const room = new State.Room(raid, {
    key: 'SCABARAS_BOSS', spawn: { x: 3535, y: 5408, z: 0 },
    bounds: { minX: 3543, minY: 5400, maxX: 3559, maxY: 5416, z: 0 },
  });
  raid.rooms.set(room.key, room);
  raid.roomKey = room.key;
  raid.member(player).roomKey = room.key;
  room.stage = State.STAGE.STARTED;
  const npc = NPC.create(Npcs.SOLDIER_SCARAB, new core.Location(3545, 5408, 0));
  npc.setIndex(9002);
  npc.setRegistered(true);
  npc.setNeedsPlacement(false);
  npc.setMaxHitpoints(hitpoints);
  npc.setHitpoints(hitpoints);
  npc.__toaRoom = room;
  npc.__toaPoints = points;
  const hooks = {};
  const { api } = handlerApi({
    core,
    onPlayerDealtDamage: (handler) => { hooks.dealt = handler; },
    onCustomEvent: (name, handler) => { hooks[name] = handler; },
  });
  require('../plugins/minigames/toa/Raid.TombsOfAmascut')(api);
  const method = new (class extends core.CombatMethod { type() { return core.CombatType.MELEE; } })();
  let cycle = 500;
  const attack = (damage) => {
    const pending = new core.PendingHit(player, npc, method,
      { delay: 0, damage, rollAccuracy: false, experience: false, handleAfterHitEffects: false });
    hooks.dealt({ player, target: npc, hit: pending });
    return pending;
  };
  const land = (pending) => {
    const queue = npc.getCombat().getHitQueue();
    queue.addPendingDamage(pending.getHits());
    queue.process(cycle++);
  };
  t.after(() => {
    npc.setRegistered(false);
    player.setRegistered(false);
    raid.dispose();
    party.disband();
  });
  return { player, sent, raid, room, npc, hooks, attack, land, Shared, State, core };
}

test('room points are credited for the health a hit lands for, not for the roll it was queued with', (t) => {
  const { raid, npc, player, attack, land } = creditFixture(t, { hitpoints: 40 });
  const member = raid.member(player);
  // Two hits in flight on a 40-hitpoint boulder: each one was capped at the 40 hitpoints standing
  // when it was queued, so crediting at the attack paid 80 for 40 damage.
  const first = attack(100);
  const second = attack(100);
  assert.equal(member.roomPoints, 0, 'nothing is credited at the attack');
  land(first);
  land(second);
  assert.equal(npc.getHitpoints(), 0);
  assert.equal(member.roomPoints, 40, 'the health both hits took, once');
  assert.equal(member.damageDone, 40, 'and the counter live shows says 40 too');
});

test('a hit the room cuts credits only what it takes, and an immune one credits nothing', (t) => {
  const { raid, room, npc, player, attack, land, State } = creditFixture(t, { hitpoints: 500 });
  const member = raid.member(player);
  // The room cuts the part in place at the impact, as Akkha's floor does (`clampToFloor`) and the
  // Wardens' filter does (`zeroHit`); the PendingHit is never replaced.
  const floored = attack(100);
  for (const part of floored.getHits()) part.setDamage(20);
  floored.updateTotalDamage();
  land(floored);
  assert.equal(member.roomPoints, 20, 'the 20 the floor left, not the 100 that was rolled');
  const immune = attack(80);
  for (const part of immune.getHits()) part.setDamage(0);
  immune.updateTotalDamage();
  land(immune);
  assert.equal(member.roomPoints, 20, 'an immune hit pays nothing');
  assert.equal(npc.getHitpoints(), 480);
  // A hit still in flight when the room completes: its points were settled with the room.
  const late = attack(30);
  room.stage = State.STAGE.COMPLETED;
  land(late);
  assert.equal(member.roomPoints, 20, 'and a hit landing after the room completed pays nothing either');
});

test('the damage counters leave out an NPC worth no points, as live’s do', (t) => {
  const { raid, npc, player, sent, attack, land, Shared } = creditFixture(t, { points: 0 });
  const member = raid.member(player);
  land(attack(30));
  const counters = sent.filter(([key, id]) => key === 'sendVarbit'
    && (id === Shared.VARBIT.DAMAGE_DONE || id === Shared.VARBIT.DAMAGE_DONE_CURRENT));
  assert.deepEqual(counters, [], 'the Wardens’ core takes splats with no counter');
  assert.equal(member.damageDone, 0, 'nor does it count towards the raid’s total');
  assert.equal(member.roomPoints, 0, 'and it is worth nothing');
  assert.equal(npc.__toaDamageBy.get(player), 30, 'but the NPC still remembers who hit it');
});

test('a completion sends the path’s rumbling before the drop, which stays on the boss and lasts', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const core = PluginManager.getCoreApi();
  CachePipeline.initialize();
  const order = [];
  Shared.bind({
    core: {
      ...core,
      World: { getProcessCycle: () => 100 },
      CombatSpecial: { updateBar: () => {} },
      ItemOnGroundManager: {
        registerLocation: (player, item, tile, area, options) => order.push(['drop', item.getId(), tile, options]),
      },
    },
    emitCustomEvent: (name) => order.push([name]),
  });
  const player = raidPlayer('dropper');
  // The book is already read, as live's account had it: only the trophy drops, as at tick 573.
  player.getPacketSender = () => ({ getVarbit: () => 1, sendRunEnergy() {} });
  // The boss kill's restore, not under test here.
  Object.assign(player, {
    setSpecialPercentage() {}, setPoisonDamage() {}, setVenomed() {}, setRunEnergy() {},
    getSkillManager: () => ({ getRestingLevel: () => 99, getCurrentLevel: () => 99 }),
  });
  player.sendMessage = (message) => order.push(['say', message]);
  const raid = Object.assign(Object.create(State.Raid.prototype), {
    settings: { isActive: (key) => key === 'WALK_THE_PATH' },
    pathsCompleted: [], pathLevels: [0, 0, 0, 0], pathKey: null, results: [],
    players: [player], original: new Set(['dropper']), area: null,
    sendPathLevels: () => {},
    completeRoomPoints: () => {}, revive: () => {}, sendCompletionMessages: () => {},
    member: () => ({ points: 5000, roomPoints: 0, roomScores: [], tallies: {} }),
  });
  const room = Object.assign(Object.create(State.Room.prototype), {
    raid, def: { key: 'APMEKEN_BOSS', boss: 'Ba-Ba', path: 'APMEKEN', spawn: { x: 3792, y: 5408, z: 0 } },
    stage: State.STAGE.STARTED, startCycle: 100, teamSize: 1, diedHere: new Set(), npcs: new Set(), objects: new Map(),
    taskKey: {}, failed: false, destroyed: false,
    roomPlayers: () => [player],
    inChallenge: () => true,
    cancelTasks: () => {}, closeBossHud: () => {}, onComplete: () => {},
    lootSource: () => ({ __toaDamageBy: new Map([[player, 300]]) }),
  });
  t.after(() => Shared.bind({ core }));
  room.complete();
  // Live, tick 573: the completion, the two rumblings, then the banana and its line.
  assert.equal(order[0][0], 'say');
  assert.ok(order[0][1].startsWith('Challenge complete: Ba-Ba.'), order[0][1]);
  for (const index of [1, 2]) {
    assert.equal(order[index][0], 'say');
    assert.match(order[index][1], /^You hear a mysterious rumbling coming from the Path of \w+\.<\/col>$/,
      'live’s rumbling line closes a colour: it ends in </col>');
  }
  assert.equal(order[3][0], 'drop');
  assert.equal(order[3][1], 27221, 'the trophy');
  assert.deepEqual({ x: order[3][2].getX(), y: order[3][2].getY(), z: order[3][2].getZ() },
    { x: 3812, y: 5407, z: 0 }, 'on the boss’s body');
  assert.deepEqual({ ...order[3][3] }, { goesGlobal: false, despawnDelay: 18000 },
    'with live’s long despawn');
  assert.deepEqual(order.slice(4).map(([name]) => name), ['drops:received', 'loot-tracker:add-npc'],
    'and its two lines after the object, as live sends them');
});

test('replacing a map object with a non-blocking one frees its tiles to walk', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  const { Location } = require('../dist/game/model/Location');
  const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
  const { GameObject } = require('../dist/game/entity/impl/object/GameObject');
  const core = PluginManager.getCoreApi();
  CachePipeline.initialize();
  RegionManager.init();
  const player = raidPlayer('walker');
  const { raid, room, Shared } = raidFixture(t, [player]);
  const tiles = [5279, 5280, 5281].map((y) => new Location(3820, y, 0));
  const blocked = () => tiles.map((tile) => RegionManager.blocked(tile, raid.area));
  // The map store fills as regions load, and a test process need not have this one's: put the map's
  // own copy of the exit barrier (id, shape, face and its clipping) where the cache would have it.
  for (const tile of tiles) {
    if (MapObjects.getType(tile, 10, null)) continue;
    MapObjects.add(new GameObject(45135, tile, 10, 1, null).markMapOriginal());
  }
  assert.deepEqual(blocked(), [true, true, true]);
  // As Apmeken's completion replaces each tile with live's invisible non-blocking form (29733).
  for (const tile of tiles) room.setObject(29733, { x: tile.getX(), y: tile.getY(), z: 0 }, 10, 1);
  assert.deepEqual(blocked(), [false, false, false], 'the map’s copy stopped clipping with the replacement');
  assert.deepEqual(tiles.map((tile) => room.objectAt({ x: tile.getX(), y: tile.getY(), z: 0 }, 10).getId()),
    [29733, 29733, 29733], 'and the client is shown the open form');
  assert.ok(Shared.floorFree(raid.area, tiles[1]), 'so the player can step from (3819,5280) to (3821,5280)');
  room.resetObjects();
  assert.deepEqual(blocked(), [true, true, true], 'the closed barrier comes back with its clipping');
});

test('the raid’s music is the room’s, and a room without one keeps the area’s ambience', (t) => {
  const { raid, room, State } = raidFixture(t, [raidPlayer('listener')]);
  assert.equal(State.Room.prototype.getMusicTrack(), null, 'a room with no track of its own says nothing');
  assert.equal(raid.area.getMusicTrack(raid.players[0]), null, 'so the area leaves the ambience playing');
  room.getMusicTrack = (player) => (room.isStarted() ? 741 : null);
  assert.equal(raid.area.getMusicTrack(raid.players[0]), null, 'a boss’s track waits for its challenge');
  room.start();
  assert.equal(raid.area.getMusicTrack(raid.players[0]), 741, 'and the area asks the player’s room for it');
});

test('the Apmeken arena’s entry lands on the one tile live uses', () => {
  const { ROOMS } = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  assert.deepEqual({ ...ROOMS.APMEKEN_BOSS.spawn, spread: ROOMS.APMEKEN_BOSS.spread },
    { x: 3792, y: 5408, z: 0, spread: { x: 0, y: 0 } },
    'live teleports the party to (3792,5408) and nowhere else (rev 243 capture, tick 309)');
});

// ---------------------------------------------------------------------------------------------
// The five core seams this patch adds for the room patches: each plugin-facing name, driven.

test('an NPC route can reach a diagonal tile, and a wall on the way still refuses it', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { NPC } = require('../dist/game/entity/impl/npc/NPC');
  const { PathFinder } = require('../dist/game/model/movement/path/PathFinder');
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  const core = PluginManager.getCoreApi();
  CachePipeline.initialize();
  RegionManager.init();
  new NpcDefinitionLoader().load();
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel), new core.Location(3544, 5408, 0));
  player.setIndex(1310);
  player.setUsername('diagonal');
  player.setNeedsPlacement(false);
  player.setRegistered(true);
  const npc = NPC.create(Npcs.SOLDIER_SCARAB, new core.Location(3545, 5409, 0));
  npc.setRegistered(true);
  npc.setNeedsPlacement(false);
  t.after(() => { npc.setRegistered(false); player.setRegistered(false); });
  assert.equal(PathFinder.reachedEntity(player, npc), false, 'the route finder’s own one-tile reach has no corners');
  assert.equal(PathFinder.reachedEntityWithinTile(player, npc), true, 'the corner beside it counts');
  // Zebak's jug push sets `reachDiagonal` on the NPC route event; the route itself is untouched.
  const fired = [];
  player.getMovementQueue().walkToEntity(npc, () => fired.push('pushed'), 1, false, false, 1, true);
  assert.deepEqual(fired, ['pushed'], 'the push fires from the corner, with no step first');
  // A corner the map does not let them step through does not count: (3691,5280) is a wall, so the
  // diagonal from (3690,5280) to (3691,5281) is refused.
  player.setLocation(new core.Location(3690, 5280, 0));
  npc.setLocation(new core.Location(3691, 5281, 0));
  assert.equal(PathFinder.reachedEntityWithinTile(player, npc), false, 'no wall between them, either');
});

test('an exact move can end past the tile the NPC stands on, as a spawn that glides out does', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { NPC } = require('../dist/game/entity/impl/npc/NPC');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const core = PluginManager.getCoreApi();
  CachePipeline.initialize();
  new NpcDefinitionLoader().load();
  const spawn = new core.Location(3808, 5166, 1);
  const npc = NPC.create(Npcs.ZEBAK, spawn);
  npc.setRegistered(true);
  npc.setNeedsPlacement(false);
  t.after(() => npc.setRegistered(false));
  npc.exactMove(spawn, { endOffsetX: 1, endOffsetY: 0, angle: 512 });
  assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], [3808, 5166], 'its own tile stays where it is');
  const move = npc.getExactMove();
  assert.deepEqual([move.endOffsetX, move.endOffsetY, move.angle], [1, 0, 512]);
  const view = PlayerSession.prototype.exactMoveView.call({}, move, npc.getLocation());
  assert.equal(view.startDeltaX, 0, 'the glide starts on its own tile');
  assert.deepEqual([view.endDeltaX, view.endDeltaY], [1, 0], 'and ends one tile out on the client');
  // Without an offset nothing changes for the ordinary glide.
  npc.exactMove(new core.Location(3810, 5166, 1));
  const plain = PlayerSession.prototype.exactMoveView.call({}, npc.getExactMove(), npc.getLocation());
  assert.deepEqual([plain.startDeltaX, plain.endDeltaX], [-2, 0], 'the old two-tile glide, as before');
});

test('an NPC can be sent with no overhead hitpoints bar, and a head bar can be taken away', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { NPC } = require('../dist/game/entity/impl/npc/NPC');
  const core = PluginManager.getCoreApi();
  CachePipeline.initialize();
  new NpcDefinitionLoader().load();
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setIndex(1320);
  player.setUsername('bars');
  player.setNeedsPlacement(false);
  player.setRegistered(true);
  const npc = NPC.create(Npcs.SOLDIER_SCARAB, new core.Location(3545, 5408, 0));
  npc.setRegistered(true);
  npc.setNeedsPlacement(false);
  npc.setMaxHitpoints(100);
  npc.setHitpoints(100);
  t.after(() => { npc.setRegistered(false); player.setRegistered(false); });
  const view = () => PlayerSession.prototype.createActorUpdates.call(session, npc, npc.getMaxHitpoints(), false);
  npc.showHitsplat(10, null, undefined, player);
  assert.deepEqual(view().health, { current: 100, max: 100, bar: undefined }, 'a hit sends the hitpoints bar as usual');
  // The Wardens’ core: every splat, no bar over its head.
  npc.setHealthBarVisible(false);
  npc.showHitsplat(10, null, undefined, player);
  const bare = view();
  assert.ok(bare.hits?.length, 'the splat still goes out');
  assert.equal(bare.health, undefined, 'with no hitpoints bar');
  npc.setHealthBarVisible(true);
  // Kephri’s phase three takes her bar away: `removeHeadbar` marks it removed, which `npcViews`
  // passes on and the encoder writes as the client's own removed form (duration 32767).
  npc.removeHeadbar(13);
  assert.deepEqual(npc.getHeadbars(), [{ id: 13, remove: true }]);
});

test('a splat the room sets keeps its type, and a max hit takes its max-hit form', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { NPC } = require('../dist/game/entity/impl/npc/NPC');
  const core = PluginManager.getCoreApi();
  CachePipeline.initialize();
  new NpcDefinitionLoader().load();
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setIndex(1330);
  player.setUsername('splats');
  player.setNeedsPlacement(false);
  player.setRegistered(true);
  const npc = NPC.create(Npcs.KEPHRI, new core.Location(3555, 5408, 0));
  npc.setRegistered(true);
  npc.setNeedsPlacement(false);
  npc.setMaxHitpoints(220);
  npc.setHitpoints(220);
  t.after(() => { npc.setRegistered(false); player.setRegistered(false); });
  const type = () => PlayerSession.prototype.createActorUpdates.call(session, npc, npc.getMaxHitpoints(), false).hits[0].type;
  // Kephri’s shield, splat 18 (19 for everyone else), and 44 on a max hit, as 16 is 43.
  npc.showHitsplat(30, { mine: 18, others: 19 }, undefined, player);
  assert.equal(type(), 18, 'a room’s own splat is left alone');
  npc.resetUpdating();
  npc.showHitsplat(48, { mine: 18, others: 19 }, undefined, player, 48);
  assert.equal(type(), 44, 'the max-hit form of 18 is 44');
});

/** Attributes the two hands of the seam test: the one whose click asks to resolve on arrival. */
const ARRIVAL_TAG = 'toa:operate-on-arrival';

test('an object operation that opts in is answered on the tick the player arrives, not the next', (t) => {
  // The Scabaras matching plate: on live a click made from a distance turns the tile on the tick
  // the player steps beside it, and here a tick later. Real cache locs on the room's own floor, the
  // real click entry, the real pursuit/step/walk-to order, and the loc the client is sent.
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  const { ObjectManager } = require('../dist/game/entity/impl/object/ObjectManager');
  const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
  const { GameObject } = require('../dist/game/entity/impl/object/GameObject');
  const { Location } = require('../dist/game/model/Location');
  const { ObjectActionPacketListener } = require('../dist/net/packet/impl/ObjectActionPacketListener');
  const core = PluginManager.getCoreApi();
  const { TaskManager, World } = core;
  CachePipeline.initialize();
  RegionManager.init();
  RegionManager.loadMapFiles(3569, 5286);
  // The board's own locs: 45380 is the floor tile under one, 45356-45364 the down faces and
  // 45365-45373 the up face each shows when turned.
  const BACKDROP = 45380;
  const spots = [{ down: 45356, up: 45365, x: 3569, y: 5286 }, { down: 45357, up: 45366, x: 3569, y: 5274 }];
  const placed = [];
  const place = (id, x, y) => {
    const object = new GameObject(id, new Location(x, y, 0), 22, 1, null);
    ObjectManager.register(object, true);
    placed.push(object);
  };
  for (const { down, x, y } of spots) place(down, x, y);
  t.after(() => {
    for (const object of placed) ObjectManager.deregister(object, true);
    for (const { x, y } of spots) MapObjects.add(new GameObject(BACKDROP, new Location(x, y, 0), 22, 1, null).markMapOriginal());
  });
  // The room's own handler, plus the one line this seam adds at the route.
  const turned = [];
  const api = PluginManager.createApi('ArrivalContractTest');
  api.onObjectRoute((event) => {
    if (event.player.getAttribute(ARRIVAL_TAG) === true) event.operateOnArrival = true;
  });
  api.onObjectInteraction((event) => {
    if (event.handled) return;
    const spot = spots.find(({ down }) => down === event.objectId);
    if (!spot) return;
    place(spot.up, spot.x, spot.y);
    turned.push(event.player.getUsername());
    event.handled = true;
  });

  let now = 0;
  const seen = new Map();
  const make = (name, x, y, optsIn) => {
    const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    const session = new PlayerSession(channel);
    const player = new Player(session, new Location(x, y, 0));
    session.setPlayer(player);
    player.setIndex(1350 + seen.size);
    player.setUsername(name);
    player.setAttribute('bot-skip-persistence', true);
    player.setAttribute(ARRIVAL_TAG, optsIn);
    player.setNeedsPlacement(false);
    player.setRegistered(true);
    // A test session has replayed no scene; the loc changes go out as a logged-in player's would.
    t.mock.method(session, 'isTileInScene', () => true);
    const record = { sent: [], tiles: [] };
    seen.set(name, record);
    t.mock.method(player.getPacketSender(), 'sendObject', (object) => {
      record.sent.push({ tick: now, id: object.getId(), at: [object.getLocation().getX(), object.getLocation().getY()] });
      return player.getPacketSender();
    });
    t.after(() => {
      TaskManager.cancelTasks(player.getIndex());
      player.setRegistered(false);
    });
    return player;
  };
  const asked = make('arrivalAsked', 3563, 5286, true);
  const plain = make('arrivalPlain', 3563, 5274, false);
  const raiders = [[asked, spots[0]], [plain, spots[1]]];
  // The loc changes go to the players whose scene holds the tile: their own senders record them.
  t.mock.method(World, 'forEachNetworkPlayer', (send) => { send(asked); send(plain); });
  // One owner turn, in Player.process order: the pre-step pursuit, the step, then the walk-to pass.
  const tickOnce = () => {
    now++;
    for (const [player] of raiders) {
      const queue = player.getMovementQueue();
      queue.beginCycle();
      queue.processEntityPursuit();
      if (queue.hasPendingWork()) queue.process();
      TaskManager.processWalkTo(player.getIndex());
    }
    TaskManager.process();
    for (const [player, spot] of raiders) {
      const where = player.getLocation();
      seen.get(player.getUsername()).tiles.push(Math.max(Math.abs(where.getX() - spot.x), Math.abs(where.getY() - spot.y)));
      player.resetUpdating();
    }
  };
  for (const [player, spot] of raiders) new ObjectActionPacketListener().executeAction(player, spot.down, spot.x, spot.y, 1);
  assert.equal(asked.getMovementQueue().hasRoute(), true, 'the click walks the player to the board');
  for (let i = 0; i < 8; i++) tickOnce();
  const face = (player, id) => seen.get(player.getUsername()).sent.find((entry) => entry.id === id);
  const arrival = (player) => seen.get(player.getUsername()).tiles.findIndex((distance) => distance <= 1) + 1;
  const askedFace = face(asked, spots[0].up);
  assert.deepEqual(askedFace.at, [3569, 5286], 'the up face goes into the tile that was clicked');
  assert.equal(askedFace.tick, arrival(asked), 'an operation that opts in is answered on the arrival tick');
  assert.equal(face(plain, spots[1].up).tick, arrival(plain) + 1, 'an ordinary one still waits for the following tick');
  assert.deepEqual(turned, ['arrivalAsked', 'arrivalPlain'], 'both hands ran, each on its own tick');
});

test('the raid pins the Scabaras room’s scene and leaves every other room player-centred', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { World } = require('../dist/game/World');
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  const { Location } = require('../dist/game/model/Location');
  const core = PluginManager.getCoreApi();
  CachePipeline.initialize();
  RegionManager.init();
  const { raid } = raidFixture(t, [raidPlayer('scenepin')]);
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setIndex(1340);
  player.setUsername('scenepin');
  player.setNeedsPlacement(false);
  player.setAttribute('bot-skip-persistence', true);
  World.getPlayers().add(player);
  const frames = [];
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (frame) => { frames.push(frame); return send(frame); };
  let tick = 0;
  // ServerPacketId.REBUILD_NORMAL is a const enum, erased at runtime (ServerPackets.ts: 141).
  const zonesSeen = () => frames.filter((frame) => frame[0] === 141)
    .map((frame) => [frame.readUInt16BE(3), frame.readUInt16BE(5)]);
  const flushAt = (x, y) => {
    player.setLocation(new Location(x, y, 0));
    player.setArea(raid.area);
    frames.length = 0;
    session.flushClient(++tick);
    return zonesSeen();
  };
  t.after(() => { player.setRegistered(false); World.getPlayers().remove(player); });
  // Region 14162 is the Scabaras room: live's instance puts the scene at its region base - 16 tiles.
  assert.deepEqual(flushAt(3522, 5279), [[444, 660]], 'entering the room rebuilds to live’s scene');
  assert.deepEqual(flushAt(3540, 5290), [], 'and walking across it keeps that scene');
  // Past this tile a player-centred base would move again: x 3540 -> 3580.
  assert.deepEqual(flushAt(3580, 5300), [], 'including past the tile that used to move the base');
  // The next region along is the Scabaras arena, which live does not pin.
  // (3535,5408) centred on the player: ((3535-48)&~7, (5408-48)&~7) = (3480,5360) -> zone (441,676).
  assert.deepEqual(flushAt(3535, 5408), [[441, 676]], 'the arena goes back to the player-centred base');
  assert.deepEqual(flushAt(3540, 5408), [], 'which then behaves as it always did');
});

/** Every value a hit can take, from its lowest roll to its highest: calls the hit once for each. */
function rollEvery(t, Shared) {
  let roll = 0;
  let last = 0;
  t.mock.method(Shared, 'random', (min, max) => { last = max - min; return Math.min(max, min + roll); });
  return (hit) => {
    const values = [];
    for (roll = 0; roll === 0 || roll <= last; roll++) values.push(hit());
    roll = 0;
    return values;
  };
}

/** The damage factor of Kephri, Zebak and everything else: raid level and path level together, up to 2.5. */
const underOneCap = (raidLevel, pathLevel) => Math.min(2.5, 1 + 0.004 * raidLevel + (pathLevel && 0.03 + 0.05 * pathLevel));

(() => {

// ---------------------------------------------------------------- Path of Apmeken and Ba-Ba

/** One of the two rooms' classes, from the plugin's own registration. */
function toaRoomClass(modulePath, key) {
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const register = Raid.registerRoom;
  let Room = null;
  Raid.registerRoom = (name, room) => { if (name === key) Room = room; };
  const noop = () => {};
  try {
    require(modulePath)(new Proxy({ core: PluginManager.getCoreApi() }, { get: (target, name) => (name in target ? target[name] : noop) }));
  } finally {
    Raid.registerRoom = register;
  }
  assert.ok(Room, `${key} is registered`);
  return Room;
}

/** A player with a tile, hitpoints and a packet sender that records what a room sends it. */
function roomPlayer(name, x, y, { hitpoints = 99, registered = true } = {}) {
  const sent = { sounds: [], messages: [], graphics: [] };
  const player = {
    name, hitpoints, registered,
    getLocation: () => new (require('../dist/game/model/Location').Location)(x, y, 0),
    getX: () => x, getY: () => y,
    getHitpoints() { return this.hitpoints; },
    setHitpoints(value) { this.hitpoints = value; },
    isRegistered: () => player.registered,
    isPlayer: () => true,
    isVenomed: () => player.venomed === true,
    setVenomed(value) { player.venomed = value; },
    setPoisonDamage() {},
    getPoisonDamage: () => 0,
    isPoisoned: () => false,
    getDisplayName: () => name,
    sendMessage: (message) => sent.messages.push(message),
    performAnimation() {},
    performGraphic() {},
    getPacketSender: () => ({
      sendSound: (id, loops, delay) => sent.sounds.push([id, delay]),
      sendAreaSound: (id, sx, sy, z, loops, delay, range) => sent.sounds.push([id, delay, range, sx, sy]),
      sendGlobalGraphic: (graphic, location) => sent.graphics.push([graphic.id, graphic.height, location.getX(), location.getY()]),
    }),
    getMovementQueue: () => ({ reset() {}, setBlockMovement() {}, size: () => 0 }),
    getSkillManager: () => ({ decreaseCurrentLevel() {}, getMaxLevel: () => 99, getCurrentLevel: () => 99 }),
    getCombat: () => ({ reset() {}, getHitQueue: () => ({ addPendingDamage() {} }), getTarget: () => null, attack() {} }),
  };
  player.sent = sent;
  return player;
}

/**
 * The hits a venom affliction deals, through the core's own effect rather than a rule of this test's: venom
 * deals its stored damage and climbs two a hit to a cap of 20 (`CombatPoisonEffect.execute`). A non-player
 * entity needs no poison clock, so the effect is stepped 30 ticks between hits by hand.
 */
function venomHits(stored, hits = 8) {
  const { CombatPoisonEffect } = require('../dist/game/task/impl/CombatPoisonEffect');
  const damage = [];
  const entity = {
    poisonDamage: stored,
    isRegistered: () => true,
    getHitpoints: () => 99,
    isPlayer: () => false,
    isVenomed: () => true,
    isPoisoned: () => true,
    getPoisonDamage() { return this.poisonDamage; },
    setPoisonDamage(value) { this.poisonDamage = value; },
    setVenomed() {},
    getVenomGeneration: () => 0,
    setLastVenomDamage() {},
    getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: (list) => damage.push(...list.map((hit) => hit.getDamage())) }) }),
  };
  const effect = new CombatPoisonEffect(entity);
  for (let hit = 0; hit < hits; hit++) for (let tick = 0; tick < 30; tick++) effect.execute();
  return damage;
}

test('a venom pool leaves venom that ramps as the core’s does, and is gone 30 ticks after it was laid', () => {
  const Apmeken = toaRoomClass('../plugins/minigames/toa/Apmeken.TombsOfAmascut', 'APMEKEN_PUZZLE');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
  const poisonEntity = PluginManager.getCoreApi().CombatFactory.poisonEntity;
  const applied = [];
  PluginManager.getCoreApi().CombatFactory.poisonEntity = (entity, severity, kind) => { applied.push([severity, kind]); return true; };
  try {
    const player = roomPlayer('venomed', 3806, 5278);
    const timers = [];
    const objects = [];
    const room = Object.assign(Object.create(Apmeken.prototype), {
      raid: { players: [], settings: { raidLevel: 300, isActive: () => false }, completeTask() {}, failTask() {}, refreshHudStates() {}, damageFactor: () => 1.5 },
      pools: new Map([['3806,5278', { x: 3806, y: 5278, z: 0 }]]),
      corrupted: new Set(), roofTicks: 0, nextCorruptedGlow: 0, ending: false,
      isStarted: () => true,
      challengePlayers: () => [player],
      later: (ticks, action) => { timers.push([ticks, action]); },
      complete: () => {},
      setObject: (...args) => objects.push(args),
      failPerfect() {},
      hurt: (target, amount) => Shared.damage(target, room.maxHit ? amount : amount),
      maxHit: (base) => Math.floor(base * 1.5),
      graphic() {},
      tickBaboons() {},
      tickEnding() {},
    });
    room.tick();
    assert.equal(applied.length, 1, 'the pool venoms through the core path rather than setting the bare flag');
    const [severity, kind] = applied[0];
    assert.equal(kind, 2, 'the venom form of the call, which is the one the core makes for a venomous monster');
    assert.equal(player.venomed, undefined, 'the flag is left to the core: `isVenomed` is the flag AND a stored damage');
    // What the player then takes, through the core's own effect. Live's venom hitsplat on a pool reads 6-8, so
    // the stored value is the bottom of that window: the top of the pool's own per-tick range would be a
    // shorter ramp with two hits clamped at the cap, which is a venom live never shows.
    assert.deepEqual(venomHits(severity), [6, 8, 10, 12, 14, 16, 18, 20], 'venom deals its stored damage and climbs two a hit to 20');
    assert.deepEqual(venomHits(8), [8, 10, 12, 14, 16, 18, 20, 20], 'where the top of the pool’s own range is not the start');
    room.placePool(new (require('../dist/game/model/Location').Location)(3804, 5280, 0));
    assert.equal(timers[timers.length - 1][0], 30, '514 of 514 live pools go 30 ticks after they are laid');
  } finally {
    PluginManager.getCoreApi().CombatFactory.poisonEntity = poisonEntity;
  }
});

/** `invisible_type8` of the map's own end barrier at (3820,5279-5281), which blocks until the room opens it. */
const BARRIER_ID = 45135;

test('the Path of Apmeken end barrier leaves its three tiles walkable, not merely relabelled', () => {
  const Apmeken = toaRoomClass('../plugins/minigames/toa/Apmeken.TombsOfAmascut', 'APMEKEN_PUZZLE');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const core = PluginManager.getCoreApi();
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  CachePipeline.initialize();
  // The cache's map files are read once per process (a second initialize leaves the map index on a closed store),
  // so the barrier the map has at these three tiles is registered here instead: id 45135, shape 10, rotation 1,
  // which is what the cache's own map gives at (3820,5279-5281).
  core.RegionManager.init();
  // The raid's own area clips the map's objects per party; this one records the clipping a party sees.
  const clips = new Map();
  const area = {
    entities: [],
    getObjects: () => [],
    add(entity) { entity.setArea(area); this.entities.push(entity); },
    detach(entity) { this.entities = this.entities.filter((entry) => entry !== entity); },
    removeTemplateObject() {}, restoreTemplateObject() {}, isDestroyed: () => false,
    hasClip: (location) => clips.has(`${location.getX()},${location.getY()},${location.getZ()}`),
    getClip: (location) => clips.get(`${location.getX()},${location.getY()},${location.getZ()}`) ?? 0,
    setClip: (location, mask) => clips.set(`${location.getX()},${location.getY()},${location.getZ()}`, mask | 0),
  };
  const room = Object.assign(Object.create(Apmeken.prototype), {
    teamSize: 1, startCycle: 0,
    def: Shared.ROOMS.APMEKEN_PUZZLE,
    objects: new Map(),
    raid: { area, completeTask() {}, failTask() {}, refreshHudStates() {} },
    challengePlayers: () => [], roomPlayers: () => [],
    later: () => {}, complete: () => {},
    pools: new Map(),
    setSight() {},
  });
  // The map's own barrier blocks: that is what the player could not pass.
  const barrierTiles = [5279, 5280, 5281].map((y) => new core.Location(3820, y, 0));
  for (const tile of barrierTiles) core.ObjectManager.register(new core.GameObject(BARRIER_ID, tile, 10, 1, null).markBaseMap(), true);
  for (const tile of barrierTiles) {
    assert.equal(Shared.floorFree(area, tile), false, `(${tile.getX()}, ${tile.getY()}) starts blocked`);
  }
  room.onComplete();
  // What the client sees, tile by tile: the map's barrier gone and the invisible non-blocking form in its
  // place, at the rotation live sends. One instance of each, in that order.
  const barrier = [...room.objects.entries()].filter(([key]) => key.startsWith('3820,'));
  assert.deepEqual(barrier.map(([, entry]) => [entry.current?.getId() ?? null, entry.base?.id]),
    [[29733, BARRIER_ID], [29733, BARRIER_ID], [29733, BARRIER_ID]], 'the open form over each base tile');
  assert.deepEqual(barrier.map(([, entry]) => entry.current.getFace()), [1, 1, 1], 'live’s rotation 1');
  // And the tiles themselves: a player standing west of them may step east into each, which is the walk live's
  // player makes from (3818,5281) to (3822,5281) without clicking the barrier.
  for (const y of [5279, 5280, 5281]) {
    assert.equal(Shared.floorFree(area, new core.Location(3820, y, 0)), true, `(${3820}, ${y}) is walkable`);
    assert.equal(core.RegionManager.blockedEast(new core.Location(3819, y, 0), area), false, `a step east from 3819 crosses it at ${y}`);
    assert.equal(Shared.floorFree(area, new core.Location(3822, y, 0)), true, `and the far side at ${y}`);
  }
});

test('a dead baboon’s body waits three ticks, and Ba-Ba’s four, as live’s does', () => {
  CachePipeline.initialize();
  new NpcDefinitionLoader().load();
  // `npc-combat-defs.json` had no row, so the engine's default of 2 applied and every corpse - and the room's
  // completion, which waits on the last one's removal - left a tick early.
  for (const id of [11709, 11710, 11711, 11712, 11713, 11714, 11715, 11716, 11717, 11718]) {
    assert.equal(NpcDefinition.forId(id).getDeathTicks(), 3, `${id}: 9755 to the \`del\` is +3 in 37 of 37 live baboon deaths`);
  }
  // n is per NPC, not per animation: the Ba-Ba room's own baboons wait one longer on the same 9755, and Ba-Ba
  // one longer again on 9754.
  assert.equal(NpcDefinition.forId(11781).getDeathTicks(), 4, 'the Ba-Ba room’s baboon: +4 on the same 9755');
  for (const id of [11778, 11779, 11780]) {
    assert.equal(NpcDefinition.forId(id).getDeathTicks(), 4, `${id}: 9754 to the \`del\` is +4 in about 20 live kills`);
  }
});

test('a volatile explodes one tile from a player, on the 3x3 NPC live draws its blast on', () => {
  const Apmeken = toaRoomClass('../plugins/minigames/toa/Apmeken.TombsOfAmascut', 'APMEKEN_PUZZLE');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const { Location } = require('../dist/game/model/Location');
  const core = PluginManager.getCoreApi();
  Shared.bind({ core, emitCustomEvent: () => {} });
  const player = roomPlayer('near', 3808, 5282);
  const animations = [];
  const spawns = [];
  const graphics = [];
  const baboon = {
    __toaBaboon: { kind: 'volatile', blastTicks: 0 },
    getLocation: () => new Location(3805, 5282, 0),
    getHitpoints: () => 8,
    isRegistered: () => true,
    performAnimation(animation) { animations.push(animation.getId?.() ?? animation.id); },
    setUntargetable() {},
    getCombat: () => ({ reset() {}, attack() {}, getTarget: () => null }),
    getMovementQueue: () => ({ reset() {}, setBlockMovement() {} }),
  };
  const room = Object.assign(Object.create(Apmeken.prototype), {
    raid: { players: [player], settings: { raidLevel: 300, isActive: () => false }, failTask() {}, completeTask() {}, damageFactor: () => 1 },
    baboons: new Set([baboon]),
    challengePlayers: () => [player],
    roomPlayers: () => [player],
    pools: new Map(),
    later: (ticks, action) => { timers.push([ticks, action]); },
    setObject() {},
    spawn: (id, tile) => { spawns.push([id, tile.x, tile.y]); return { performGraphic: (graphic) => graphics.push(graphic.id), __toaScripted: false }; },
    despawn() {},
    graphic: (...args) => graphics.push(args[0]),
    hurt() {},
    failPerfect() {},
  });
  const timers = [];
  room.tickBaboons([player]);
  assert.deepEqual(animations, [], 'three tiles away is not close enough to arm it');
  player.getLocation = () => new Location(3806, 5282, 0);
  room.tickBaboons([player]);
  assert.deepEqual(animations, [], 'it stops beside the player and arms later');
  // Stepping away no longer saves the volatile from blowing where it stopped.
  player.getLocation = () => new Location(3808, 5282, 0);
  room.tickBaboons([player]);
  assert.deepEqual(animations, [9756], 'the animation on the next room tick');
  assert.equal(baboon.__toaBaboon.blastTicks, 2, 'the blast lands two ticks later');
  room.tickBaboons([player]);
  room.tickBaboons([player]);
  assert.deepEqual(spawns, [[11745, 3804, 5281]], 'the 3x3 NPC, one tile south-west of the volatile');
  assert.ok(graphics.includes(2249), 'the body graphic goes on the NPC');
  assert.ok(graphics.includes(131), 'and the fire on the volatile’s own tile');
  assert.deepEqual(player.sent.sounds.filter(([id]) => id === 156), [[156, 5, 6, 3805, 5282]], 'an area sound, range 6, five cycles late');
});

test("a baboon's shot homes on the player, with live's arc, and its magic hit sounds at the victim", () => {
  const Apmeken = toaRoomClass('../plugins/minigames/toa/Apmeken.TombsOfAmascut', 'APMEKEN_PUZZLE');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const { Location } = require('../dist/game/model/Location');
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
  const player = roomPlayer('target', 3804, 5282);
  const shots = [];
  const tileProjectile = Shared.tileProjectile;
  Shared.tileProjectile = (area, from, to, id, options) => { shots.push({ to, id, options }); return 3; };
  try {
    const npc = (id, x = 3800) => ({
      __toaBaboon: { kind: 'ranged' },
      getId: () => id,
      getLocation: () => new Location(x, 5282, 0),
      getDefinition: () => ({ getMaxHit: () => 4 }),
      performAnimation() {},
    });
    const room = Object.assign(Object.create(Apmeken.prototype), {
      raid: { players: [player] }, roomPlayers: () => [player], challengePlayers: () => [player],
      baboons: new Set(),
      styledHit: () => ({ isAccurate: () => true, getTotalDamage: () => 0 }),
      later: () => {},
    });
    room.baboonAttack(npc(11710), player, {});
    assert.equal(shots[0].to, player, 'the entity, not the tile: every live send names the player');
    assert.equal(shots[0].id, 2242, 'the first thrower');
    assert.equal(shots[0].options.progress, 32, 'live’s arc for a thrown baboon shot');
    room.baboonAttack(npc(11713), player, {});
    assert.equal(shots[1].id, 2243, 'and the second thrower’s own');
    // The mage three tiles off the target: max(50, 37 + 5 x 3) = 52 cycles after the send.
    const magic = { ...npc(11711, 3801), __toaBaboon: { kind: 'magic' } };
    room.baboonAttack(magic, player, {});
    assert.equal(shots[2].options.progress, 50, 'live’s arc for a baboon’s magic');
    assert.equal(shots[2].options.angle, 15, 'angle 15, not the engine’s 16');
    const impact = player.sent.sounds.filter(([id]) => id === 158);
    assert.deepEqual(impact, [[158, 52, 4, 3804, 5282]], 'the hit sounds at the victim’s tile as the bolt ends');
    // And it is the flight, not a constant: a tile further out is five cycles later.
    room.baboonAttack({ ...npc(11711), __toaBaboon: { kind: 'magic' } }, player, {});
    assert.deepEqual(player.sent.sounds.filter(([id]) => id === 158)[1], [158, 57, 4, 3804, 5282], 'a four-tile flight is five cycles longer');
  } finally {
    Shared.tileProjectile = tileProjectile;
  }
});

test('a baboon spawns facing the player it goes for, a cursed one south', () => {
  const Apmeken = toaRoomClass('../plugins/minigames/toa/Apmeken.TombsOfAmascut', 'APMEKEN_PUZZLE');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const { Direction } = PluginManager.getCoreApi();
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
  const player = roomPlayer('target', 3808, 5200);
  const faces = [];
  const room = Object.assign(Object.create(Apmeken.prototype), {
    teamSize: 1, wave: 0, baboons: new Set(), raid: { settings: { raidLevel: 0, isActive: () => false } },
    challengePlayers: () => [player],
    later: () => {},
    spawn: (id, tile, options) => {
      faces.push([id, tile.x, tile.y, options.face]);
      return {
        setRollFactor() {}, setFlag() {}, setPositionToFace() {},
        getMovementQueue: () => ({ setBlockMovement() {} }),
        getCombat: () => ({ setAttackDelay() {}, attack() {} }),
      };
    },
  });
  room.spawnWave({ waves: [[Npcs.BABOON_BRAWLER, Npcs.BABOON_THROWER, Npcs.CURSED_BABOON]], special: [], extra: [] });
  assert.equal(faces.length, 3);
  for (const [id, x, y, face] of faces) {
    const expected = id === Npcs.CURSED_BABOON ? Direction.SOUTH.getId() : room.faceTowards({ x, y }, player.getLocation());
    assert.equal(face, expected);
  }
  assert.equal(room.faceTowards({ x: 3808, y: 5290 }, player.getLocation()), Direction.SOUTH.getId());
  assert.equal(room.faceTowards({ x: 3800, y: 5192 }, player.getLocation()), Direction.NORTH_EAST.getId());
});

test("the Path of Apmeken ends on the last baboon's removal tick, not at its last hitpoint", () => {
  const Apmeken = toaRoomClass('../plugins/minigames/toa/Apmeken.TombsOfAmascut', 'APMEKEN_PUZZLE');
  let completed = 0;
  const corpse = { isRegistered: () => true };
  const room = Object.assign(Object.create(Apmeken.prototype), {
    ending: true, endingAt: 100, lastDown: corpse, complete: () => { completed += 1; },
  });
  // A shaman's thrall is hooked on the same death event, and it dying after the last baboon must not become
  // the corpse the room watches - that is the two-ticks-early completion over again.
  const thrall = { __toaBaboon: { kind: 'thrall' }, isRegistered: () => false };
  room.baboons = new Set([corpse, thrall]);
  room.baboonDied(thrall);
  assert.equal(room.lastDown, corpse, 'a thrall is never the corpse the room ends on');
  room.tickEnding(102);
  assert.equal(completed, 0, 'the death animation is still running');
  corpse.isRegistered = () => false;
  room.tickEnding(103);
  assert.equal(completed, 1, 'the `del` tick is live’s completion tick');
});

/** A Ba-Ba room instance, off its own prototype, with the timers under the test's control. */
function babaFixture(overrides = {}) {
  const BaBa = toaRoomClass('../plugins/minigames/toa/BaBa.TombsOfAmascut', 'APMEKEN_BOSS');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
  const timers = [];
  const objects = [];
  const graphics = [];
  const sounds = [];
  // `Room.settings` and `.area` are getters off the raid, so the raid carries them.
  const room = Object.assign(Object.create(BaBa.prototype), {
    settingsCache: { gap: true, shaking: false, dash: false, japes: false, faith: false },
    raid: { players: [], settings: { raidLevel: 300, isActive: () => false }, completeTask() {}, failTask() {}, damageFactor: () => 1 },
    state: { boulders: false, script: [], scriptDelay: 0, slam: null, rockDue: 0, rockImpactAt: 0, fallAt: 0, baboonAt: 0, target: null, underneath: 2, shadowCycle: 3, lastHp: 99, phasesWaiting: 0 },
    baboons: [null, null],
    sarcophagi: [],
    boulders: new Set(),
    contacts: new Map(),
    rockTiles: [],
    rubbleAt: 0,
    rubble: [null, null],
    nextRubble: [null, null],
    peels: new Map(),
    dying: false,
    later: (ticks, action) => { timers.push([ticks, action]); },
    setObject: (...args) => objects.push(args),
    graphic: (...args) => graphics.push(args),
    despawn: () => { room.despawned += 1; },
    despawned: 0,
    failPerfect() {},
    maxHit: (base) => base,
    damageFactor: () => 1,
    isStarted: () => true,
    challengePlayers: () => room.players ?? [],
    roomPlayers: () => room.players ?? [],
    ...overrides,
  });
  room.timers = timers;
  room.objects = objects;
  room.graphics = graphics;
  room.sounds = sounds;
  return room;
}

test('a destroyed boulder rolls its last tile and is gone on the next tick', () => {
  const { Location } = require('../dist/game/model/Location');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const walked = [];
  const walkStraight = Shared.walkStraight;
  Shared.walkStraight = (npc, tile) => walked.push([tile.getX(), tile.getY()]);
  try {
    const boulder = {
      __toaBoulder: { cracked: true, life: 9 },
      getHitpoints: () => 0,
      isRegistered: () => true,
      setFlag() {},
      getLocation: () => new Location(3807, 5407, 0),
    };
    const room = babaFixture();
    room.boulders.add(boulder);
    room.tickBoulders([]);
    assert.deepEqual(walked, [[3806, 5407]], 'it takes the step live’s boulder takes after the killing hit');
    assert.equal(room.boulders.size, 0, 'and it is off the field the tick after the hit, not five');
    assert.equal(room.despawned, 1);
  } finally {
    Shared.walkStraight = walkStraight;
  }
});

test('one boulder contact is one hit, and its box is the three tiles its model covers', () => {
  const { Location } = require('../dist/game/model/Location');
  const knockbacks = [];
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const knockback = Shared.knockback;
  Shared.knockback = (player, dx, dy) => knockbacks.push([player.name, dx, dy]);
  const { bossHit } = Shared;
  const hurt = [];
  Shared.bossHit = (target, amount) => hurt.push([target.name, amount]);
  try {
    // Live's hit: a size-3 boulder anchored at 3809 covering x 3809-3811 and a player on its own column.
    const boulder = {
      __toaBoulder: { cracked: false, life: 9 },
      getHitpoints: () => 25,
      isRegistered: () => true,
      setFlag() {},
      getMovementQueue: () => ({ setBlockMovement() {}, reset() {}, addSteps() {}, size: () => 0 }),
      getLocation: () => new Location(3809, 5407, 0),
    };
    const room = babaFixture();
    room.boulders.add(boulder);
    const player = roomPlayer('pushed', 3809, 5409);
    room.players = [player];
    room.tickBoulders([player]);
    const after = knockbacks.length;
    assert.equal(after, 1, 'the knockback');
    assert.deepEqual(knockbacks[0], ['pushed', -5, 0], 'live pushes five tiles');
    room.players = [roomPlayer('east', 3811, 5409)];
    room.tickBoulders(room.players);
    assert.equal(knockbacks.length, after + 1, 'the east column of its three is inside the box');
    // The same contact on the next tick is not a second hit, even if the player is still inside the box.
    room.tickBoulders(room.players);
    assert.equal(knockbacks.length, after + 1, 'a contact is tested once, so a boulder does not chain');
    // And neither is the boulder one wave behind, which is the chain live does not have: the player it threw
    // stays where he is thrown, so a second boulder inside the grace is not a second hit either.
    const behind = { ...boulder, getLocation: () => new Location(3811, 5407, 0) };
    room.boulders.clear();
    room.boulders.add(behind);
    room.tickBoulders(room.players);
    assert.equal(knockbacks.length, after + 1, 'the wave behind does not hit him on the next tick');
    room.forgetContacts(1e9);
    room.tickBoulders(room.players);
    assert.equal(knockbacks.length, after + 2, 'once the grace is up a later wave hits him again');
  } finally {
    Shared.knockback = knockback;
    Shared.bossHit = bossHit;
  }
});

test('the pit needs the wall column: one tile past it, the line and the hit three ticks later', () => {
  const { Location } = require('../dist/game/model/Location');
  const knocked = [];
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const knockback = Shared.knockback;
  Shared.knockback = (player, dx) => knocked.push([player.name, dx]);
  try {
    const boulder = {
      __toaBoulder: { cracked: false, life: 9 },
      getHitpoints: () => 25,
      isRegistered: () => true,
      setFlag() {},
      getMovementQueue: () => ({ setBlockMovement() {}, reset() {}, addSteps() {}, size: () => 0 }),
      getLocation: () => new Location(3797, 5407, 0),
    };
    // Standing on the wall column: live pushes him one tile past it (3798 -> 3797).
    const room = babaFixture();
    room.boulders.add(boulder);
    const onWall = roomPlayer('onwall', 3798, 5408);
    room.tickBoulders([onWall]);
    assert.deepEqual(knocked, [['onwall', -1]], 'one tile west, onto 3797');
    assert.deepEqual(room.timers.map(([ticks]) => ticks), [3], 'and the fall resolves three ticks later');
    // Six tiles out, the same capture's surviving case: the push is clamped to the wall and nothing falls.
    const second = babaFixture();
    second.boulders.add({ ...boulder, getLocation: () => new Location(3802, 5407, 0) });
    const far = roomPlayer('far', 3803, 5408);
    second.tickBoulders([far]);
    assert.deepEqual(knocked[1], ['far', -5], 'clamped at the wall, as live’s 39-damage knockback was');
    assert.deepEqual(second.timers.map(([ticks]) => ticks), [1], 'an ordinary boulder hit, no pit');
    // The fall itself: the line, its sound and a hit for what is left, with no animation.
    const pit = babaFixture();
    const victim = roomPlayer('falling', 3797, 5408, { hitpoints: 6 });
    const animations = [];
    victim.performAnimation = (animation) => animations.push(animation);
    const SharedDamage = Shared.damage;
    const hitFor = [];
    Shared.damage = (target, amount) => { hitFor.push([target.name, amount]); target.hitpoints -= amount; };
    try {
      pit.fallIntoPit(victim);
    } finally {
      Shared.damage = SharedDamage;
    }
    assert.deepEqual(hitFor, [['falling', 6]], 'the hit is for what the player has left, not a fixed number');
    assert.deepEqual(victim.sent.messages, ['@mes_hl_red@You\'re pushed straight into a deep pit! Ouch!</col>']);
    assert.deepEqual(victim.sent.sounds, [[519, 0]], 'the hit’s own sound, which live plays');
    assert.deepEqual(animations, [], 'live plays no fall animation at all');
    assert.equal(victim.hitpoints, 0, 'the hit takes the player’s remaining hitpoints');
  } finally {
    Shared.knockback = knockback;
  }
});

test('Ba-Ba is targetable in her digging body from the first throw, and only melee ends the block', () => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const BaBa = toaRoomClass('../plugins/minigames/toa/BaBa.TombsOfAmascut', 'APMEKEN_BOSS');
  // The plugin's own combat method and its hit hook, from a second registration under a recording proxy.
  const noop = () => {};
  const registered = [];
  const hooks = {};
  require('../plugins/minigames/toa/BaBa.TombsOfAmascut')(new Proxy({
    core: PluginManager.getCoreApi(),
    onNpcHitModify: (handler) => { hooks.hit = handler; },
    registerNpcCombatMethodProvider: (ids, method) => registered.push(method),
  }, { get: (target, name) => (name in target ? target[name] : noop) }));
  // The room registers hers and then her baboons' method: hers is the one on the six-tick cycle.
  const methods = registered.find((method) => new method().attackSpeed() === 6);
  assert.ok(methods && hooks.hit, 'the combat method and the hit hook are registered');
  let ended = 0;
  const room = Object.assign(Object.create(BaBa.prototype), {
    state: { boulders: true, script: [[1, () => {}]], slam: null },
    isStarted: () => true,
    endBoulders: () => { ended += 1; },
  });
  const baba = { __toaRoom: room, __toaBaba: true, getLocation: () => ({ getX: () => 3810, getY: () => 5406, getZ: () => 0 }) };
  assert.equal(new methods().canAttack(baba), true, "live's digging form carries the Attack option");
  const { CombatType } = PluginManager.getCoreApi();
  const hit = (type) => ({ getAttacker: () => ({ isPlayer: () => true }), getCombatType: () => type });
  hooks.hit({ npc: baba, hit: hit(CombatType.MAGIC) });
  hooks.hit({ npc: baba, hit: hit(CombatType.RANGED) });
  assert.equal(ended, 0, 'magic and ranged fire leaves the boulders rolling and her in the digging body');
  hooks.hit({ npc: baba, hit: hit(CombatType.MELEE) });
  assert.equal(ended, 1, 'melee is what interrupts them');
  // And she does not swing out of a block either: the block's own script owns her. The target here is a real
  // player in the arena, so this is the block's own refusal and not the challenge-area one.
  const inArena = roomPlayer('down', 3800, 5408);
  room.challengePlayers = () => [inArena];
  assert.deepEqual(room.attack(inArena, Raid.styleMethod('melee')), [], 'no swing while a boulder phase runs');
});

test("Ba-Ba's aggro is the descent: the arena's own bounds decide who she takes", () => {
  const { Location } = require('../dist/game/model/Location');
  const { Room } = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  // The rule is the room's own challenge area, so run `challengePlayers` for real: APMEKEN_BOSS's bounds start
  // at x=3796, the descent lands a player at 3800 and the upper platform is 3790.
  const arenaOf = (players) => {
    const holder = Object.create(Room.prototype);
    holder.def = Shared.ROOMS.APMEKEN_BOSS;
    holder.raid = { players, member: () => ({ ghost: false }), roomFor: () => holder };
    return holder.challengePlayers();
  };
  const upTop = roomPlayer('uptop', 3790, 5407);
  const down = Object.assign(roomPlayer('down', 3800, 5408), { isPlayer: () => false });
  assert.deepEqual(arenaOf([upTop, down]).map((player) => player.name), ['down'],
    'a player still on the upper platform is outside the challenge area');
  const targeted = [];
  const resets = [];
  const baba = {
    getLocation: () => new Location(3815, 5406, 0),
    performAnimation() {},
    getCombat: () => ({
      getTarget: () => room.currentTarget ?? null,
      attack: (player) => { targeted.push(player.name); room.currentTarget = player; },
      reset: () => { resets.push(1); room.currentTarget = null; },
    }),
  };
  const room = babaFixture();
  room.baba = baba;
  room.styledHit = () => 'a swing';
  room.challengePlayers = () => arenaOf([upTop, down]);
  room.takeTarget(room.challengePlayers());
  assert.deepEqual(targeted, ['down'], 'the descent is what arms her, and an attacker up top cannot pull her');
  room.takeTarget(room.challengePlayers());
  assert.deepEqual(targeted, ['down'], 'and she keeps the target she has');
  assert.deepEqual(room.attack(upTop, Raid.styleMethod('melee')), [], 'no swing at a player who has not descended');
  assert.deepEqual(room.attack(down, Raid.styleMethod('melee')), ['a swing'], 'and a swing at one who has');
  // A target who leaves the arena is dropped rather than kept.
  baba.getCombat = () => ({
    getTarget: () => room.currentTarget ?? null,
    attack: (player) => { targeted.push(player.name); room.currentTarget = player; },
    reset: () => { resets.push(1); room.currentTarget = null; },
  });
  room.challengePlayers = () => arenaOf([upTop]);
  room.takeTarget(room.challengePlayers());
  assert.equal(resets.length >= 1, true, 'she lets go of a player who is no longer down there');
});

test('a solo raid gets two baboons, and a party of eight the six live sends', () => {
  const room = babaFixture({ resetSarcophagi() {}, teamSize: 1 });
  room.build();
  assert.equal(room.baboons.length, 2, 'live sends two in a solo raid (352 and 564); ours sent one');
  assert.deepEqual([3, 6, 8].map((size) => {
    const other = babaFixture({ resetSarcophagi() {}, teamSize: size });
    other.build();
    return other.baboons.length;
  }), [3, 4, 6], 'and 3, 4 and 6 at party sizes 3, 6 and 8');
});

test('the slam landing covers its inner rings’ corners and only the tips of its last', () => {
  const { Location } = require('../dist/game/model/Location');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const floorFree = Shared.floorFree;
  Shared.floorFree = () => true;
  const landing = (overrides = {}) => {
    const room = babaFixture(overrides);
    room.baba = { performAnimation() {}, getCombat: () => ({ reset() {}, attack() {} }) };
    room.state.slam = { centre: new Location(3806, 5408, 0), fast: false, target: null, at: 0 };
    const tiles = [];
    room.graphic = (id, tile, options) => tiles.push([tile.getX(), tile.getY(), options?.delay]);
    room.slam([]);
    return tiles;
  };
  try {
    // The five-by-five slam: a solid block, corners included.
    const small = landing();
    assert.equal(small.length, 25, 'the whole five-by-five square: live covers a solid block');
    assert.ok(small.some(([x, y]) => x === 3804 && y === 5406), 'its far corner included');
    // Shaking Things Up's seven-by-seven: rings 1 and 2 solid, ring 3 only the four cardinal tips, which is how
    // live draws it (delay 18 is 2 to 4 tiles over 23 public slams and never a corner).
    const large = landing({ settingsCache: { gap: true, shaking: true, dash: false, japes: false, faith: false } });
    assert.equal(large.length, 29, 'the seven-by-seven square less the twenty non-cardinal tiles of its border');
    const tips = large.filter(([, , delay]) => delay === 18).map(([x, y]) => [x - 3806, y - 5408]);
    assert.deepEqual(tips, [[-3, 0], [0, -3], [0, 3], [3, 0]], 'only the four cardinal tips at delay 18');
    assert.ok(!large.some(([x, y, delay]) => delay === 18 && x !== 3806 && y !== 5408), 'and never a corner of it');
    assert.equal(large.filter(([, , delay]) => delay === 12).length, 16, 'ring 2 stays a solid square with its corners');
  } finally {
    Shared.floorFree = floorFree;
  }
});

test("Ba-Ba's lines are client colour tags, and her Perfect line names the player as every raid room's does", () => {
  const room = babaFixture();
  const player = roomPlayer('unprayed', 3800, 5408);
  player.isPlayer = () => true;
  player.getPrayerActive = () => [];
  let failed = [];
  room.failPerfect = (reason) => failed.push(reason);
  room.baba = { performAnimation() {}, getCombat: () => ({ reset() {}, attack() {} }) };
  room.styledHit = () => ({ getTotalDamage: () => 0 });
  room.challengePlayers = () => [player];
  room.throwRock([player]);
  assert.deepEqual(player.sent.messages, ['@mes_hl_mag@Ba-Ba throws a large boulder at you.</col>'],
    'the client resolves the colour, as live’s `@mes_hl_mag@` does');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const knockback = Shared.knockback;
  Shared.knockback = () => {};
  try {
    room.knockToWall();
  } finally {
    Shared.knockback = knockback;
  }
  assert.equal(player.sent.messages[1], '@mes_hl_mag@Ba-Ba screams and knocks you back!</col>');
  room.attack(player, {});
  const { displayName } = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  assert.ok(displayName(player), 'the fixture player has a name to print');
  assert.deepEqual(failed, [`${displayName(player)} didn't pray against a melee attack.`],
    'the named form the raid rooms print ("<name> lost water from their container", "<name> was hit by an orb")');
});

test('the first block ends in her own body and the second in the coffin form, where she stays', () => {
  const transforms = [];
  const room = babaFixture({
    baba: {
      getCombat: () => ({ reset() {} }),
      getMovementQueue: () => ({ setBlockMovement() {} }),
      performAnimation() {},
      setUntargetable() {},
      setNpcTransformationId: (id) => transforms.push(id),
    },
  });
  room.state.phasesDone = 0; // the room's own start state
  for (let block = 0; block < 2; block++) {
    room.state.boulders = true;
    room.endBoulders();
    assert.equal(room.state.boulders, false, 'the block is over');
  }
  // Live's block-end transformations in one fight are `toa_baba` (11778) at the first and `toa_baba_coffin`
  // (11779) at the second, and she is 11779 from there to her death: 409 then 514 in a rev 243 Expert raid,
  // the same order in 234/03280, 234/00844, 235/03429 and 227/00553.
  assert.deepEqual(transforms, [Npcs.BA_BA, Npcs.BA_BA_2], 'her own body after the first block, the coffin after the second');
});

test('her death is the coffin form, and the room is over on the removal tick', () => {
  const transforms = [];
  let registered = true;
  let started = true;
  let completed = 0;
  const room = babaFixture({
    baba: { getHitpoints: () => 0, setNpcTransformationId: (id) => transforms.push(id), isRegistered: () => registered },
    isStarted: () => started,
    complete: () => { completed += 1; started = false; },
  });
  room.died();
  assert.deepEqual(transforms, [11779], 'live’s `toa_baba_coffin`');
  assert.deepEqual(room.timers, [], 'no timer of ours: the room ends on her body’s removal');
  room.tick();
  assert.equal(completed, 0, 'still on the field with her death animation to run');
  registered = false;
  room.tick();
  assert.equal(completed, 1, 'live’s `del` and “Challenge complete” share a tick');
  room.tick();
  assert.equal(completed, 1, 'and the room completes once');
});

test('a boulder a player’s shot will destroy stops colliding, as the player’s rule from live has it', () => {
  const { Location } = require('../dist/game/model/Location');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const knockbacks = [];
  const knockback = Shared.knockback;
  Shared.knockback = (player, dx) => knockbacks.push([player.name, dx]);
  try {
    // The shot is rolled when it is cast: 25 is what a weak boulder dies to on live (25 of 25), and it is still
    // in the air when the player is inside the boulder's box.
    const boulderWith = (pending) => ({
      __toaBoulder: { cracked: false, life: 9 },
      getHitpoints: () => 25,
      isRegistered: () => true,
      setFlag() {},
      getMovementQueue: () => ({ setBlockMovement() {}, reset() {}, addSteps() {}, size: () => 0 }),
      getLocation: () => new Location(3809, 5407, 0),
      getCombat: () => ({
        getHitQueue: () => ({
          getPendingHitsFrom: (player) => (player.name === 'shooter' ? pending.map((damage) => ({ getTotalDamage: () => damage })) : []),
        }),
      }),
    });
    const player = roomPlayer('shooter', 3810, 5407);
    const room = babaFixture();
    room.players = [player];
    room.boulders.add(boulderWith([25]));
    room.tickBoulders([player]);
    assert.deepEqual(knockbacks, [], 'the boulder is already dead: no knockback and no splat, as on live');
    // One point short of it and the boulder is still alive, so the contact happens as before.
    const short = babaFixture();
    short.players = [player];
    short.boulders.add(boulderWith([24]));
    short.tickBoulders([player]);
    assert.deepEqual(knockbacks, [['shooter', -5]], 'a shot that does not kill it leaves it colliding');
  } finally {
    Shared.knockback = knockback;
  }
});

test('the rock throw, the slam and the rockfall land on live’s tick, not a tick early', (t) => {
  const { Location } = require('../dist/game/model/Location');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const core = PluginManager.getCoreApi();
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  // The clock is the room's own: a countdown armed in the attack phase used to be decremented by the same
  // cycle's room phase and lose its first tick, which put every one of these a tick early.
  let cycle = 1000;
  t.mock.method(core.World, 'getProcessCycle', () => cycle);
  const { bossHit } = Shared;
  const floorFree = Shared.floorFree;
  const landed = [];
  Shared.bossHit = (player, amount) => landed.push([cycle, player.name, amount]);
  Shared.floorFree = () => true;
  const ticking = (overrides = {}) => {
    const room = babaFixture(overrides);
    // The room's real challenge area, so the slam's own return to a target in the arena is the real one.
    room.def = Shared.ROOMS.APMEKEN_BOSS;
    room.baba = {
      getHitpoints: () => 500, getMaxHitpoints: () => 500,
      getLocation: () => new Location(3815, 5406, 0),
      getSize: () => 4,
      getCombat: () => ({ getTarget: () => null, reset() {}, attack() {} }),
      getMovementQueue: () => ({ reset() {}, setBlockMovement() {}, size: () => 0 }),
      getAnimation: () => null,
      performAnimation() {}, setUntargetable() {}, setNpcTransformationId() {}, isRegistered: () => true,
    };
    return room;
  };
  const run = (room, from, to) => { for (cycle = from; cycle <= to; cycle++) room.tick(); };
  try {
    // The rock throw: live's message and its impact are 7 ticks apart (3 of 3 main game, 25 of 31 public).
    const rock = ticking();
    const target = roomPlayer('rocked', 3800, 5408);
    rock.players = [target];
    cycle = 1000;
    rock.throwRock([target]);
    run(rock, 1000, 1010);
    assert.deepEqual(landed.filter(([tick]) => tick >= 1000), [[1007, 'rocked', 39]], 'message + 7');
    // The slam: its shadows go out on the swing and the landing follows them 5 ticks on with Shaking Things Up.
    const slam = ticking({ settingsCache: { gap: true, shaking: true, dash: false, japes: false, faith: false } });
    const slammed = roomPlayer('slammed', 3800, 5408);
    slam.players = [slammed];
    slam.state.shadowCycle = 1;
    cycle = 2000;
    slam.attack(slammed, {});
    run(slam, 2000, 2010);
    assert.deepEqual(landed.filter(([tick]) => tick >= 2000), [[2005, 'slammed', 24]], 'its shadows + 5');
    // The rockfall: the mark is followed by the fall 6 ticks on in the path-0 room.
    const fall = ticking({ pathLevel: () => 0 });
    const under = roomPlayer('under-rock', 3800, 5408);
    fall.players = [under];
    // Two piles already down, so the fall marks the player's tile alone and nothing new is spawned.
    fall.rubble = [{ __toaCover: { pending: 0 } }, { __toaCover: { pending: 0 } }];
    fall.state.fallAt = 3000;
    run(fall, 3000, 3010);
    assert.deepEqual(landed.filter(([tick]) => tick >= 3000).map(([tick, name]) => [tick, name]), [[3006, 'under-rock']],
      'the mark + 6');
  } finally {
    Shared.bossHit = bossHit;
    Shared.floorFree = floorFree;
  }
});

test('a rock that lands behind cover draws the cover’s impact, not the rock’s, on the player', () => {
  const { Location } = require('../dist/game/model/Location');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const { bossHit } = Shared;
  const hits = [];
  Shared.bossHit = (player, amount) => hits.push([player.name, amount]);
  try {
    const room = babaFixture();
    const player = roomPlayer('sheltered', 3800, 5408);
    const graphics = [];
    player.performGraphic = (graphic) => graphics.push([graphic.id, graphic.height]);
    const rubble = {
      __toaCover: { kind: 'rubble', pending: 0 },
      getLocation: () => new Location(3800, 5409, 0),
      getSize: () => 1,
      getHitpoints: () => 10,
      setHitpoints() {},
      performGraphic: (graphic) => graphics.push(['rubble', graphic.id, graphic.height]),
    };
    room.rubble[0] = rubble;
    room.graphic = (id, tile) => graphics.push([id, tile.getX(), tile.getY()]);
    room.landRock([player]);
    assert.deepEqual(graphics, [[1605, 0], ['rubble', 1463, 50]],
      'the shared attack’s impact on the player, the rock’s own on the rubble NPC');
    assert.deepEqual(hits, [], 'the cover takes it, so the player takes nothing');
  } finally {
    Shared.bossHit = bossHit;
  }
});

test('the boulder knockback is live’s delayed knockdown, and a boulder spawns facing west', () => {
  const { Location } = require('../dist/game/model/Location');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const knockback = Shared.knockback;
  Shared.knockback = () => {};
  try {
    const animations = [];
    const player = roomPlayer('knocked', 3807, 5407);
    player.performAnimation = (animation) => animations.push([animation.getId(), animation.getDelay()]);
    const boulder = {
      __toaBoulder: { cracked: false, life: 9 },
      getHitpoints: () => 25,
      isRegistered: () => true,
      getLocation: () => new Location(3805, 5407, 0),
    };
    const room = babaFixture();
    room.players = [player];
    room.collide(boulder, [player], boulder.getLocation(), 100);
    assert.deepEqual(animations, [[7210, 20]], '`human_knockdown` (7210) with live’s delay of 20');
  } finally {
    Shared.knockback = knockback;
  }
  // The spawn angle: every live boulder add carries `spawnangle=west` before it rolls.
  const spawned = [];
  const room = babaFixture({ spawn: (id, _tile, options) => { spawned.push([id, options?.face]); return null; } });
  room.rollBoulder({ x: 3813, y: 5407 }, false);
  assert.deepEqual(spawned.map(([, face]) => face), [PluginManager.getCoreApi().Direction.WEST.getId()],
    'west, as every live boulder add is');
});

test("the path level comes on top of the +150% cap for Ba-Ba's boulders and her rock in a party, and not for her other hits", (t) => {
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const { Raid } = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const everyRoll = rollEvery(t, Shared);
  const hits = [];
  t.mock.method(Shared, 'bossHit', (player, amount) => { hits.push(amount); });
  t.mock.method(Shared, 'knockback', () => {});
  const player = roomPlayer('hit', 3807, 5407);
  // At the cap live has every one of the boulder's values at path levels 3 to 6 (rev 227). The rock's 67 to 70 are its 57 to
  // 60 there before the 15% that the leagues take off.
  for (const [raidLevel, pathLevel, boulder, rock] of [
    [0, 0, [13, 14, 15, 16, 17], 25],
    [40, 0, [15, 16, 17, 18, 19], 29],
    [300, 3, [30, 33, 35, 38, 40], 59],
    [500, 0, [32, 35, 37, 40, 42], 62],
    [500, 3, [34, 37, 40, 42, 45], 67],
    [520, 4, [35, 38, 40, 43, 46], 68],
    [530, 5, [36, 38, 41, 44, 47], 69],
    [500, 6, [36, 39, 42, 45, 48], 70],
  ]) {
    const at = `raid level ${raidLevel}, path level ${pathLevel}`;
    const room = babaFixture({ pathLevel: () => pathLevel, teamSize: 3 });
    delete room.maxHit;
    delete room.damageFactor;
    room.raid.settings.raidLevel = raidLevel;
    room.raid.damageFactor = Raid.prototype.damageFactor;
    const knock = () => {
      room.contacts.clear();
      room.collide({ getLocation: player.getLocation }, [player], player.getLocation(), 100);
      room.timers.pop()[1]();
      return hits.pop();
    };
    assert.deepEqual(everyRoll(knock), boulder, `a boulder, ${at}`);
    room.landRock([player]);
    assert.equal(hits.pop(), rock, `the rock in a party, ${at}`);
    room.teamSize = 1;
    room.landRock([player]);
    assert.equal(hits.pop(), Math.floor(39 * underOneCap(raidLevel, pathLevel)), `the rock at one raider alone, ${at}`);
    assert.equal(room.maxHit(24), Math.floor(24 * underOneCap(raidLevel, pathLevel)), `her other hits, ${at}`);
  }
});

test('her track plays from the challenge start over the raid’s ambience, and the path has its own', (t) => {
  const BaBa = toaRoomClass('../plugins/minigames/toa/BaBa.TombsOfAmascut', 'APMEKEN_BOSS');
  const Apmeken = toaRoomClass('../plugins/minigames/toa/Apmeken.TombsOfAmascut', 'APMEKEN_PUZZLE');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const player = raidPlayer('listener');
  const { raid, room } = raidFixture(t, [player], { def: Shared.ROOMS.APMEKEN_BOSS });
  // The area asks the player's room once a tick, so that is the path driven here: each room off the plugin's own
  // class, in place of the fixture's generic one. Live's ambience (730) plays from the walk in, so a boss room that
  // answered null would leave the arena's own map area - her track - running before her challenge.
  const baba = Object.create(BaBa.prototype);
  baba.stage = 'idle';
  raid.rooms.set(room.key, baba);
  assert.equal(raid.area.getMusicTrack(player), 730, 'the raid’s ambience until her challenge starts');
  baba.stage = 'started';
  assert.equal(raid.area.getMusicTrack(player), 740, 'Ape-ex Predator, the arena’s own track, from the start');
  baba.stage = 'completed';
  assert.equal(raid.area.getMusicTrack(player), 730, 'and the ambience again once the room is over');
  // The path is one of the rooms with a track of its own (741, Test of Companionship); the ambience is the other half.
  const puzzle = Object.create(Apmeken.prototype);
  puzzle.stage = 'idle';
  raid.rooms.set(room.key, puzzle);
  assert.equal(raid.area.getMusicTrack(player), 730, 'the Path of Apmeken opens on the ambience');
  puzzle.stage = 'started';
  assert.equal(raid.area.getMusicTrack(player), 741, 'and plays Test of Companionship while its challenge runs');
  puzzle.stage = 'completed';
  assert.equal(raid.area.getMusicTrack(player), 730, 'the ambience once the path is over');
  raid.rooms.set(room.key, room); // the fixture's own room back, for its teardown
});

test('Ba-Ba routefinds: the body her room creates carries the smart-pathing flag', () => {
  // The engine's own name for it, so the test does not restate the string a plugin might mistype.
  const { Combat } = require('../dist/game/content/combat/Combat');
  const { Location } = require('../dist/game/model/Location');
  const spawned = [];
  const room = babaFixture({
    openBossHud() {},
    spawnSounds() {},
    spawn: (id, tile, options) => {
      const flags = new Set();
      const npc = {
        id, options,
        getLocation: () => new Location(tile.x, tile.y, tile.z ?? 0),
        getHitpoints: () => 100,
        getCombat: () => ({ getTarget: () => null }),
        getMovementQueue: () => ({ reset() {}, setBlockMovement() {} }),
        performAnimation() {},
        setFlag: (key, value = true) => flags.add(`${key}=${value}`),
        hasFlag: (key) => flags.has(`${key}=true`),
      };
      spawned.push(npc);
      return npc;
    },
  });
  room.onStart();
  assert.equal(spawned.length, 1, 'her room creates one body, and it is the one flagged');
  assert.equal(spawned[0].options?.points, 2, 'the body under test is hers');
  assert.equal(spawned[0].hasFlag(Combat.SMART_PATHING_FLAG), true,
    'which chases through the route finder, rebuilt every tick, so what stands in her lane is walked round '
    + 'instead of stopping the engine’s one-checkpoint chase against it');
});
})();
(() => {

// ---------------------------------------------------------------- Path of Scabaras and Kephri

/**
 * The room class a ToA room unit registers, taken off its own `register` so the tests exercise the
 * real prototype: the room units hand themselves to `Raid.registerRoom` as they attach.
 */
function toaRoomClass(module, key, coreOverride = null) {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  CachePipeline.initialize();
  const core = coreOverride ?? PluginManager.getCoreApi();
  Shared.bind({ core, emitCustomEvent: () => {} });
  const registered = new Map();
  const hooks = {};
  const each = {};
  const original = State.registerRoom;
  State.registerRoom = (roomKey, roomClass) => {
    registered.set(roomKey, roomClass);
    original(roomKey, roomClass);
  };
  const noop = () => {};
  const api = new Proxy({ core, emitCustomEvent: noop }, {
    get: (target, name) => (name in target ? target[name] : (...args) => {
      if (typeof name === 'string' && name.startsWith('on') && typeof args[0] === 'function') {
        hooks[name] = args[0];
        (each[name] ??= []).push(args[0]);
      }
      if (name === 'registerNpcCombatMethodProvider') hooks.methods = [...(hooks.methods ?? []), args];
      return noop();
    }),
  });
  try {
    module(api);
  } finally {
    State.registerRoom = original;
  }
  const roomClass = registered.get(key);
  assert.ok(roomClass, `${key} is registered`);
  return { roomClass, hooks, each, Shared };
}

/** A player whose tile, distance and packets a room can read (a `core.Location` where it matters). */
function roomPlayer(name, x, y) {
  const { Location } = require('../dist/plugins/PluginManager').PluginManager.getCoreApi();
  const player = boardPlayer(name, { x, y });
  Object.assign(player, {
    isPlayer: () => true,
    isRegistered: () => true,
    getAsPlayer() { return player; },
    getLocation: () => new Location(x, y, 0),
    performAnimation() {}, performGraphic() {}, forceChat() {},
    getCombat: () => ({ reset() {}, getHitQueue: () => ({ addPendingDamage() {} }), getTarget: () => null }),
    getSize: () => 1,
    getHitpoints: () => 99,
    getSkillManager: () => ({ getMaxLevel: () => 99, getCombatLevel: () => 126 }),
  });
  return player;
}

/** A boss or scarab whose every client-visible call is recorded. */
function npcStub(x, y, id = 1) {
  const { Location } = require('../dist/plugins/PluginManager').PluginManager.getCoreApi();
  const seen = { animations: [], graphics: [], flags: new Map(), interactions: [], teleports: [], moved: [], bars: [], removedBars: [], forms: [] };
  const npc = {
    seen, id, __toa: true,
    getLocation: () => new Location(x, y, 0),
    getId: () => id,
    getSize: () => 1,
    getIndex: () => 1,
    isPlayer: () => false,
    isRegistered: () => true,
    getHitpoints: () => 100,
    getMaxHitpoints: () => 100,
    setHitpoints: (value) => (seen.hitpoints = value),
    getDefenceLevel: () => 80,
    getMovementQueue: () => ({ size: () => 0, setBlockMovement() {}, reset() {} }),
    getCombat: () => ({ reset() {}, getTarget: () => null, attack() {} }),
    performAnimation: (animation) => seen.animations.push(animation.getId()),
    performGraphic: (graphic) => seen.graphics.push(graphic.getId()),
    setFlag: (key, value = true) => seen.flags.set(key, value),
    setMobileInteraction: (mobile) => seen.interactions.push(mobile),
    holdFaceTile: (tile) => { seen.heldTile = tile; if (tile) seen.aims = (seen.aims ?? 0) + 1; },
    faceTile: (tile) => seen.facedTile = tile,
    telejump: (tile) => seen.teleports.push([tile.getX(), tile.getY()]),
    moveTo: (tile) => seen.moved.push([tile.getX(), tile.getY()]),
    setHealthBar: (bar) => seen.bars.push(bar),
    removeHeadbar: (bar) => seen.removedBars.push(bar),
    setNpcTransformationId: (form) => seen.forms.push(form),
    setUntargetable: (value) => (seen.untargetable = value), setVisible() {}, setDefenceLevel() {},
    setMaxHitpoints() {}, showHitsplat(...args) { seen.splats = [...(seen.splats ?? []), args]; },
  };
  return npc;
}

/**
 * A room off the real prototype with the plumbing a tick uses stubbed: nothing is spawned into the
 * world, and a `later` runs when the test asks for it.
 */
function roomFixture(module, key, players = []) {
  const { roomClass, hooks, Shared } = toaRoomClass(module, key);
  const room = Object.create(roomClass.prototype);
  const objects = [];
  Object.assign(room, {
    stage: 'started',
    destroyed: false,
    raid: { players, settings: { isActive: () => false }, pathLevels: [0, 0, 0, 0] },
    def: { key, path: 'SCABARAS', spawn: { x: 3549, y: 5406, z: 0 } },
    teamSize: Math.max(1, players.length),
    objects,
    timed: [],
    deaths: [],
    spawned: [],
    eggs: new Set(),
    agile: new Set(),
    swarms: new Set(),
    overlords: new Set(),
    setObject: (id, tile, type = 10, face = 0) => objects.push([id, tile.x ?? tile.getX(), tile.y ?? tile.getY(), type, face]),
    spawn: (id, tile) => { const npc = npcStub(tile.x, tile.y, id); room.spawned.push(npc); return npc; },
    despawn: (npc) => room.deaths.push(npc),
    later: (ticks, action) => { room.timed.push({ ticks, action }); return action; },
    challengePlayers: (filter = () => true) => players.filter((player) => filter(player)),
    roomPlayers: () => players,
    inChallenge: () => true,
    pathLevel: () => 0,
    hudValues: () => ({}),
  });
  return { room, hooks, Shared, players };
}

test('a lights plate’s 6561 is a synth on the player who stepped on it, not a positioned sound (Path of Scabaras)', (t) => {
  const Scabaras = require('../plugins/minigames/toa/Scabaras.TombsOfAmascut');
  const player = roomPlayer('puzzler', 3540, 5284);
  const { room, Shared } = roomFixture(Scabaras, 'SCABARAS_PUZZLE', [player]);
  Object.assign(room, {
    lights: [false, false, false, false, false, false, false, false],
    completed: [false, false, false, false],
    rotation: ['LIGHT', 'MEMORY', 'SUM', 'PILLAR'],
    canUse: () => true,
    toggleLight: () => {},
  });
  player.sent.length = 0;
  const plate = { getX: () => 3540, getY: () => 5284, getZ: () => 0 };
  assert.equal(room.stepLight(player, plate, false), true);
  // Live: `synth_sound 6561` at the lights plate (243/930108 ticks 608 and 609, the second beside the
  // completion's 2655); the positioned 6561s belong to the memory flash, the obelisk and the matched pair.
  assert.equal(player.sent.filter(([key]) => key === 'sendAreaSound').length, 0, 'nothing positioned at the plate');
  assert.equal(player.sent.filter(([key, id]) => key === 'sendSound' && id === 6561).length, 1,
    'one synth 6561 on the player who stepped');
});

test('an addition plate’s 6561 is a synth on the player who stepped, for a step and for the one that completes it (Path of Scabaras)', (t) => {
  const Scabaras = require('../plugins/minigames/toa/Scabaras.TombsOfAmascut');
  const player = roomPlayer('adder', 3540, 5284);
  const { room } = roomFixture(Scabaras, 'SCABARAS_PUZZLE', [player]);
  Object.assign(room, {
    completed: [false, false, false, false],
    rotation: ['LIGHT', 'MEMORY', 'SUM', 'PILLAR'],
    canUse: () => true,
    complete: () => {},
    setSumLights: () => {},
    sum: 0,
    sumGoal: 3,
  });
  const base = room.base('SUM');
  // SUM_OFFSETS[0] is the value-1 plates and [1] the value-2 ones: 1 is a step short of 3, then 2 completes it.
  const plate = (dx, dy) => ({ getX: () => base.x + dx, getY: () => base.y + dy, getZ: () => 0 });
  player.sent.length = 0;
  assert.equal(room.stepSum(player, plate(1, 1)), true);
  assert.equal(room.stepSum(player, plate(2, 2)), true);
  assert.equal(room.sum, 3, 'the second step reached the goal');
  assert.equal(player.sent.filter(([key]) => key === 'sendAreaSound').length, 0, 'nothing positioned at either plate');
  assert.equal(player.sent.filter(([key, id]) => key === 'sendSound' && id === 6561).length, 2,
    'a synth 6561 on the player for each of the two steps, as live sends one per sum step (227/01852)');
});

test('the addition tablet reads its number in live’s colour form, which the RuneLite helper matches (Path of Scabaras)', (t) => {
  const Scabaras = require('../plugins/minigames/toa/Scabaras.TombsOfAmascut');
  const player = roomPlayer('reader', 3538, 5277);
  const { room } = roomFixture(Scabaras, 'SCABARAS_PUZZLE', [player]);
  Object.assign(room, { sumGoal: 31, canUse: () => true });
  player.messages.length = 0;
  room.readTablet(player);
  assert.deepEqual(player.messages, ['The number @mes_hl_red@31</col> has been hastily chipped into the stone.'],
    'live rev 243 (two raids: 31 and 34); the plugin strips tags and matches `The number @.*@(\\d+) has been...`');
  const stripped = player.messages[0].replace(/<[^>]*>/g, '');
  assert.ok(/^The number @.*@(\d+) has been hastily chipped into the stone\.$/.test(stripped), 'what the plugin’s pattern sees');
});

test('a matched pair plays 6561 at both its tiles, and the last pair sends no found_gem', (t) => {
  const Scabaras = require('../plugins/minigames/toa/Scabaras.TombsOfAmascut');
  const player = roomPlayer('matcher', 3571, 5274);
  const { room } = roomFixture(Scabaras, 'SCABARAS_PUZZLE', [player]);
  Object.assign(room, {
    matchNorth: [0, 1, 2, 3, 4, 5, 6, 7, 8], matchSouth: [0, 1, 2, 3, 4, 5, 6, 7, 8],
    matched: new Set(), matchPending: true, northPick: 4, southPick: 4,
  });
  player.sent.length = 0;
  room.resolveMatch(player);
  const area = player.sent.filter(([key]) => key === 'sendAreaSound');
  assert.deepEqual(area.map(([, id, x, y, , , , range]) => [id, x, y, range]),
    [[6561, 3571, 5286, 3], [6561, 3571, 5274, 3]],
    'one 6561 at each of the pair’s two tiles, range 3');
  assert.equal(player.sent.filter(([key, id]) => key === 'sendSound' && id === 2655).length, 0,
    'a matched pair is its two positioned sounds, never found_gem');

  // The fifth pair ends the room: the message, the open exit and no found_gem either.
  room.matched = new Set([0, 1, 2, 3, 4, 5, 6, 7]);
  room.northPick = 8;
  room.southPick = 8;
  room.matchPending = true;
  player.sent.length = 0;
  player.messages.length = 0;
  room.resolveMatch(player);
  assert.deepEqual(player.messages, ['@mes_hl_gre@Puzzle 5 has been completed!'],
    'the message in live’s own colour form, with no closing tag (692 ends at the bare words)');
  assert.equal(player.sent.filter(([key, id]) => key === 'sendSound' && id === 2655).length, 0,
    'live sends no found_gem for Puzzle 5 (5 of 5 captures)');
  assert.equal(player.sent.filter(([key, id]) => key === 'sendAreaSound' && id === 6561).length, 2,
    'the pair’s two 6561s are the completion sound');
});

test('a clicked board tile turns on the tick the player walks up to it (Path of Scabaras)', (t) => {
  // The whole click: a real loc on the room's own panel, the real click entry, the real pursuit, step and
  // walk-to order, and the room's own registered route and interaction handlers. Live turns a picked tile
  // on the tick the player steps beside it - 16 of 16 picks in one Expert capture - where the 12 tsps
  // clicks that needed a walk turned it a tick later, and a mismatch flips both back a tick after.
  const Scabaras = require('../plugins/minigames/toa/Scabaras.TombsOfAmascut');
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  const { ObjectManager } = require('../dist/game/entity/impl/object/ObjectManager');
  const { GameObject } = require('../dist/game/entity/impl/object/GameObject');
  const { Location } = require('../dist/game/model/Location');
  const { ObjectActionPacketListener } = require('../dist/net/packet/impl/ObjectActionPacketListener');
  const { TaskManager, World } = PluginManager.getCoreApi();

  const BUTTON = 45359;   // toa_scabaras_memorygame_button4, the down face this pick turns up
  const TILE = 45368;     // ..._tile4, the face a key 3 shows, at the north board's offset (1,3)
  const AT = { x: 3569, y: 5286 };
  const FROM = { x: 3563, y: 5286 };
  CachePipeline.initialize();
  RegionManager.init();
  RegionManager.loadMapFiles(AT.x, AT.y);
  const object = new GameObject(BUTTON, new Location(AT.x, AT.y, 0), 22, 1, null);
  ObjectManager.register(object, true);
  t.after(() => ObjectManager.deregister(object, true));

  // The room's registered handlers, taken as `register` hands them over, then installed on the real
  // manager so the engine's click, route and interaction dispatch reach them.
  const interact = new Map();
  const onObject = Shared.onObject;
  Shared.onObject = (api, names, handler) => { for (const name of [].concat(names)) interact.set(name, handler); };
  const { each } = toaRoomClass(Scabaras, 'SCABARAS_PUZZLE');
  Shared.onObject = onObject;
  const { room } = roomFixture(Scabaras, 'SCABARAS_PUZZLE', []);
  Object.assign(room, {
    matchNorth: [0, 1, 2, 3, 4, 5, 6, 7, 8], matchSouth: [0, 1, 2, 3, 4, 5, 6, 7, 8],
    matched: new Set(), matchPending: false, northPick: -1, southPick: 5,
  });
  t.mock.method(Raid, 'roomOf', () => room);
  const changes = [];
  let now = 0;
  room.setObject = (id, tile, type = 10, face = 0) => {
    changes.push({ tick: now, id, at: [tile.x ?? tile.getX(), tile.y ?? tile.getY()], type, face });
  };
  const api = PluginManager.createApi('ScabarasBoardArrivalTest');
  api.onObjectInteraction(interact.get('Tile'));
  // The room registers two route hooks (the board's tiles and the shortcuts): install both, as `register` does.
  assert.equal(each.onObjectRoute.length, 2, 'the room hooks the route twice');
  for (const hook of each.onObjectRoute) api.onObjectRoute(hook);

  // A real session, so the movement queue, the pursuit and the walk-to pass are the engine's own.
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session, new Location(FROM.x, FROM.y, 0));
  session.setPlayer(player);
  player.setIndex(1352);
  player.setUsername('plate');
  player.setAttribute('bot-skip-persistence', true);
  player.setNeedsPlacement(false);
  player.setRegistered(true);
  t.mock.method(session, 'isTileInScene', () => true);
  t.mock.method(World, 'forEachNetworkPlayer', () => {});
  t.after(() => {
    TaskManager.cancelTasks(player.getIndex());
    player.setRegistered(false);
  });

  const beside = () => Math.max(Math.abs(player.getLocation().getX() - AT.x), Math.abs(player.getLocation().getY() - AT.y)) <= 1;
  const distances = [];
  const tickOnce = () => {
    now += 1;
    const queue = player.getMovementQueue();
    queue.beginCycle();
    queue.processEntityPursuit();
    if (queue.hasPendingWork()) queue.process();
    TaskManager.processWalkTo(player.getIndex());
    TaskManager.process();
    distances.push(beside() ? 0 : 9);
    player.resetUpdating();
  };
  const arrivalTick = () => distances.findIndex((distance) => distance === 0) + 1;

  new ObjectActionPacketListener().executeAction(player, BUTTON, AT.x, AT.y, 1);
  assert.equal(player.getMovementQueue().hasRoute(), true, 'the click walks him to the board');
  for (let tick = 0; tick < 9 && changes.length === 0; tick++) tickOnce();

  assert.equal(changes.length, 1, 'the pick turned one tile');
  assert.deepEqual(changes[0].at, [AT.x, AT.y], 'the face goes into the tile that was clicked');
  assert.equal(changes[0].id, TILE, 'as the key-3 face up, which is what the client is sent');
  assert.equal(changes[0].tick, arrivalTick(),
    'on the tick he first stands beside it, as live: not the tick after, which is where the walks on tsps landed');

  // The other side already held a different key: both faces go back down a tick after the pick.
  assert.deepEqual(room.timed.map(({ ticks }) => ticks), [1], 'the mismatch resolves a tick later, as live');
  changes.length = 0;
  room.timed.shift().action();
  assert.deepEqual(changes.map(({ id, at }) => [id, at]).sort(), [[45359, [3569, 5286]], [45361, [3573, 5274]]].sort(),
    'the clicked tile and the other side’s pick both back down');
});

test('a mismatch flips both tiles back with 6554 at each tile (Path of Scabaras)', (t) => {
  const Scabaras = require('../plugins/minigames/toa/Scabaras.TombsOfAmascut');
  const player = roomPlayer('misser', 3571, 5274);
  const { room } = roomFixture(Scabaras, 'SCABARAS_PUZZLE', [player]);
  Object.assign(room, {
    matchNorth: [0, 1, 2, 3, 4, 5, 6, 7, 8], matchSouth: [8, 7, 6, 5, 4, 3, 2, 1, 0],
    matched: new Set(), matchPending: true, northPick: 4, southPick: 5,
  });
  player.sent.length = 0;
  room.resolveMatch(player);
  const area = player.sent.filter(([key]) => key === 'sendAreaSound');
  assert.deepEqual(area.map(([, id, x, y, , , , range]) => [id, x, y, range]),
    [[6554, 3571, 5286, 3], [6554, 3569, 5274, 3]],
    'plate_close at each tile that flipped back down');
});

test('a rockfall’s three sounds are positioned at the falling tiles (Path of Scabaras)', (t) => {
  const Scabaras = require('../plugins/minigames/toa/Scabaras.TombsOfAmascut');
  const player = roomPlayer('rocked', 3544, 5286);
  const { room, Shared } = roomFixture(Scabaras, 'SCABARAS_PUZZLE', [player]);
  Object.assign(room, { rotation: ['PILLAR', 'MEMORY', 'SUM', 'LIGHT'] });
  t.mock.method(Shared, 'floorFree', () => false);
  player.sent.length = 0;
  room.pillarRockfall();
  const area = player.sent.filter(([key]) => key === 'sendAreaSound')
    .map(([, id, x, y, , , delay, range]) => [id, x, y, delay, range]);
  assert.deepEqual(area.map(([id, , , delay, range]) => [id, delay, range]),
    [[6575, 0, 6], [6556, 180, 6], [4459, 155, 3]],
    'the rumble and the landing range 6, the fall itself range 3, delays as the capture has them');
  assert.deepEqual([area[0][1], area[0][2]], [area[1][1], area[1][2]], 'the landing is at the tile that rumbled');
  assert.equal(player.sent.filter(([key]) => key === 'sendSound').length, 0, 'none of the three on the player');
});

test('the puzzle scarab’s fireball flies at live’s height, not four times it (Path of Scabaras)', () => {
  const Scabaras = require('../plugins/minigames/toa/Scabaras.TombsOfAmascut');
  const launched = [];
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const real = PluginManager.getCoreApi();
  class FakeProjectile {
    static createProjectile(from, to, id, delay, speed, startHeight, endHeight) {
      launched.push({ id, delay, speed, startHeight, endHeight });
      return { sendProjectile() {} };
    }
    static arrivalCycles() { return 51; }
  }
  const { hooks } = toaRoomClass(Scabaras, 'SCABARAS_PUZZLE', { ...real, Projectile: FakeProjectile });
  const [, method] = hooks.methods.find(([id]) => id === real.NpcIdentifiers.SCARAB);
  const npc = npcStub(3534, 5286, real.NpcIdentifiers.SCARAB);
  const target = roomPlayer('shot', 3540, 5286);
  new method().start(npc, target);
  assert.equal(launched.length, 1, 'one fireball');
  assert.deepEqual(launched.map(({ startHeight, endHeight }) => [startHeight * 4, endHeight * 4]), [[11, 22]],
    'the capture’s 11 to 22 on the wire: the code’s quarter values go out as live’s, where 44/88 was four times too high');
});

test('Kephri turns to the player’s tile, the spitter walks at him, the arcane holds her centre', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const player = roomPlayer('faced', 3553, 5411);
  const { room, Shared } = roomFixture(Kephri, 'SCABARAS_BOSS', [player]);
  room.kephri = npcStub(3549, 5406, 11719);
  room.faceKephri([player]);
  // Live's own wire form for her, kept: a tile aimed at where the player stood when the tick ran, held
  // and re-sent on every awake tick, repeats included (220 of its 302 `facing coord=` repeat the last
  // tile, 82 change it). tsps's own run sent 172 repeats of 244, so the awake aim already matched and
  // stays as it is.
  assert.deepEqual([room.kephri.seen.heldTile.getX(), room.kephri.seen.heldTile.getY()], [3553, 5411],
    'a held tile facing at the player’s own tile');
  assert.deepEqual(room.kephri.seen.interactions, [], 'and no entity facing, which live sends on 40 ticks only');
  player.hitpoints = 99;
  room.faceKephri([roomPlayer('moved', 3551, 5413)]);
  assert.deepEqual([room.kephri.seen.heldTile.getX(), room.kephri.seen.heldTile.getY()], [3551, 5413],
    're-aimed as he walks, as live’s every-tick `facing coord=` does');

  // The spitter's 26 entity facings are live's, and it walks to him: live took it from (3556,5413) to
  // (3553,5413) with the player on (3553,5411), i.e. it steps from three to five tiles out, inside its reach.
  const routes = [];
  t.mock.method(Shared.core().PathFinder, 'calculateEntityRoute', (npc, target, range) => routes.push(range));
  const spitter = npcStub(3556, 5413, 11725);
  room.tickSpitter(spitter, { attackTicks: 3 }, [player]);
  assert.equal(spitter.seen.flags.get('interaction:keep'), true,
    'interaction:keep, without which the engine drops the interaction past two tiles');
  assert.deepEqual(spitter.seen.interactions, [player], 'and the player as its entity facing');
  assert.deepEqual(routes, [2],
    'and it walks whatever the distance, stopping the two tiles out live’s own life ended on');

  // The arcane faces her centre and no one: 8 facing coord=(3551,5408) in live, no facing player=.
  const arcane = npcStub(3556, 5401, 11726);
  room.tickArcane(arcane, { kind: 'arcane', chargeDelay: 5, charges: 0, tileIndex: 1, flying: 0, hits: 0 }, [player]);
  assert.deepEqual([arcane.seen.heldTile.getX(), arcane.seen.heldTile.getY()], [3551, 5408],
    'a held tile facing at her centre');
  assert.deepEqual(arcane.seen.interactions, [], 'and no entity facing of the player');
  assert.equal(arcane.seen.flags.has('interaction:keep'), false, 'nor the flag only the spitter needs');
});

test('she faces nobody while she sleeps, and her aim comes back with her first attack (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const player = roomPlayer('slept', 3553, 5411);
  const { room, Shared } = roomFixture(Kephri, 'SCABARAS_BOSS', [player]);
  t.mock.method(Shared, 'tileProjectile', () => 0);
  t.mock.method(Shared.core().PathFinder, 'calculateWalkRoute', () => {});
  // The room's own build, so the aim and the sleep clocks are the ones the room starts with.
  room.build();

  // Live sends no facing block at all in the 57 and 54 ticks of her two sleeps (0 of the 111), where
  // tsps re-aimed a tile on 54 and 51 of them; her last aim is on the downing tick itself.
  const facings = () => room.kephri.seen.aims;
  room.tick();
  assert.equal(facings(), 1, 'up and awake: one tile aimed at the player, on her first tick');
  room.shieldTicks = 40;
  room.tick();
  assert.equal(facings(), 2, 'the downing tick keeps live’s one last aim (780, 906)');
  assert.equal(room.aiming, false, 'and her aim is off from there');
  for (let tick = 0; tick < 5; tick++) room.tick();
  assert.equal(facings(), 2, 'asleep: not one facing block over five ticks, where live sends none of 111');
  const drop = room.timed.find(({ ticks }) => ticks === 1);
  room.timed.length = 0;
  drop.action();
  assert.equal(room.kephri.seen.heldTile, null,
    'and the held tile is dropped a tick after the downing, so a viewer arriving mid-sleep is added facing nothing');

  // The wake itself sends nothing either: live's next facing after a wake is on her first auto, seven
  // ticks later (831 -> 838, 954 -> 961), so the aim restarts with the attack and not with the wake.
  room.shieldTicks = 1;
  room.tick();
  assert.equal(facings(), 2, 'the wake tick sends no facing');
  assert.equal(room.kephri.seen.heldTile, null, 'nor leaves a tile to be added facing');
  let ticksAfterWake = 0;
  while (room.aiming !== true && ticksAfterWake < 20) {
    room.tick();
    ticksAfterWake += 1;
  }
  assert.equal(room.aiming, true, 'and the aim returns');
  assert.equal(facings(), 3, 'with one face-tile block, on that tick');
  assert.ok(ticksAfterWake > 1, 'not on the tick after the wake, but with an attack of hers');
});

test('her shield flickers on live’s three-tick cycle: alive up, dead asleep (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const { room } = roomFixture(Kephri, 'SCABARAS_BOSS', []);
  room.kephri = npcStub(3549, 5406, 11719);
  room.shieldGraphicTicks = 3;
  room.shieldTicks = 0;
  for (let i = 0; i < 9; i++) room.tickShieldGraphic();
  assert.deepEqual(room.kephri.seen.graphics, [2141, 2141, 2141], 'every third tick while awake');
  room.shieldTicks = 20;
  room.kephri.seen.graphics.length = 0;
  for (let i = 0; i < 3; i++) room.tickShieldGraphic();
  assert.deepEqual(room.kephri.seen.graphics, [2142], 'and the dead shield while she sleeps');
});

test('going down and waking play the shield’s death and reform, and the enraged bar (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const player = roomPlayer('sleeper', 3551, 5411);
  const { room } = roomFixture(Kephri, 'SCABARAS_BOSS', [player]);
  room.kephri = npcStub(3549, 5406, 11721);
  room.spawnOverlord = () => {};
  room.dungAttack = () => {};
  room.raid.hitpointFactor = () => 1;
  room.phase = 0;
  room.onDowned();
  assert.deepEqual(room.kephri.seen.graphics, [2143], 'shield death on the downing tick');
  // The clock keeps running across the transition and the transition is one of its slots: live's
  // shield death is three ticks after its last alive flicker and the first dead one three after it.
  room.kephri.seen.graphics.length = 0;
  for (let i = 0; i < 3; i++) room.tickShieldGraphic();
  assert.deepEqual(room.kephri.seen.graphics, [], 'no dead flicker inside the transition’s own three ticks');
  room.tickShieldGraphic();
  assert.deepEqual(room.kephri.seen.graphics, [2142], 'the dead shield three ticks after the death graphic');

  room.swarms = new Set();
  room.medic = false;
  room.shieldTicks = 1;
  room.tickShield();
  assert.deepEqual(room.kephri.seen.graphics, [2142, 2144], 'shield reform on the wake');
  room.kephri.seen.graphics.length = 0;
  for (let i = 0; i < 2; i++) room.tickShieldGraphic();
  assert.deepEqual(room.kephri.seen.graphics, [], 'nor an alive flicker right after the reform');
  room.tickShieldGraphic();
  assert.deepEqual(room.kephri.seen.graphics, [2141], 'the alive shield three ticks after the reform');
  room.kephri.seen.graphics.length = 0;

  room.phase = 2;
  room.onDowned();
  assert.deepEqual(room.kephri.seen.graphics.at(-1), 2143, 'and at the third downing');
  assert.deepEqual(room.kephri.seen.bars.at(-1), { id: 21, width: 140 }, 'the enraged form takes bar 21');
});

test('the overlords of the second intermission come arcane, spitter, soldier, with bar 17 (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const player = roomPlayer('summoner', 3551, 5411);
  const { room } = roomFixture(Kephri, 'SCABARAS_BOSS', [player]);
  room.kephri = npcStub(3549, 5406, 11720);
  room.moreOverlords = true;
  room.phase = 1;
  const order = [];
  room.spawnOverlord = (kind) => order.push(kind);
  room.onDowned();
  for (const { action } of [...room.timed]) action();
  assert.deepEqual(order, ['arcane', 'spitting', 'soldier'],
    'live: the arcane on the downing tick, the spitter one later, the soldier two after');
  assert.deepEqual(room.timed.map(({ ticks }) => ticks), [1, 2],
    'the arcane on the downing tick itself, the rest a tick apart');

  const soldier = npcStub(3556, 5407, 11724);
  room.spawn = () => soldier;
  delete room.spawnOverlord;
  room.spawnOverlord('soldier');
  assert.deepEqual(soldier.seen.bars, [{ id: 17, width: 60 }], 'the overlords take bar 17');
  assert.equal(soldier.seen.flags.get('combat:smart-pathing'), true,
    'and it chases through the route finder: the engine’s naive chase left it stuck behind the dung 20 and 30 ticks');
});

test('a heal shows the shield regaining, as live’s heal splat does (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const { room } = roomFixture(Kephri, 'SCABARAS_BOSS', []);
  room.phase = 1;
  room.kephri = npcStub(3549, 5406, 11720);
  let hitpoints = 100;
  room.kephri.getHitpoints = () => hitpoints;
  room.kephri.setHitpoints = (value) => { hitpoints = value; };
  room.kephri.getMaxHitpoints = () => 410;
  room.raid.failTask = () => {};
  const healed = room.heal(0.08, 0.11);
  assert.ok(healed > 0, 'the swarm heals her');
  assert.deepEqual(room.kephri.seen.splats.at(-1), [healed, { mine: 11, others: 11 }],
    'a heal splat (id 11) with the amount, where tsps healed silently');

  room.phase = 3;
  room.kephri.seen.splats = [];
  assert.equal(room.heal(0.08, 0.11), 0, 'her final phase takes no healing');
  assert.deepEqual(room.kephri.seen.splats, [], 'and shows no splat');
});

test('her auto plays 6435, and the fall 5896 as a positioned sound at her centre (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const player = roomPlayer('attacked', 3551, 5411);
  const { room, Shared } = roomFixture(Kephri, 'SCABARAS_BOSS', [player]);
  room.kephri = npcStub(3549, 5406, 11719);
  room.shieldTicks = 0;
  room.falling = () => {};
  t.mock.method(Shared, 'tileProjectile', () => 0);
  player.sent.length = 0;
  room.regularAttack([player]);
  assert.deepEqual(room.kephri.seen.animations, [9577], 'her throw animation');
  assert.deepEqual(player.sent.filter(([key]) => key === 'sendSound').map(([, id]) => id), [6435],
    'the attack sound she never had');
  for (const { action } of [...room.timed]) action();
  assert.deepEqual(player.sent.filter(([key]) => key === 'sendAreaSound').map(([, id, x, y, , , , range]) => [id, x, y, range]),
    [[5896, 3551, 5408, 12]], 'the falling fireball’s sound at her centre, range 12');
});

test('an explosion’s sound plays once per event, and a bomber draws its 2148 with one of the four bursts (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const player = roomPlayer('bombed', 3550, 5413);
  const { room } = roomFixture(Kephri, 'SCABARAS_BOSS', [player]);
  room.dead = false;
  room.aerialAssault = false;
  room.raid.damageFactor = () => 1;
  room.raid.hitpointFactor = () => 1;
  room.raid.failTask = () => {};
  room.fireballHit = () => {};
  const graphics = [];
  room.graphic = (id, tile, delay, height) => graphics.push([id, tile.x, tile.y, height, delay]);
  room.later = (ticks, action) => { action(); return action; };

  room.falling(() => ({ from: { x: 3551, y: 5408, z: 0 }, id: 2266, cycles: 90, startHeight: 62, endHeight: 2 }),
    1446, 3, null, 'Kephri\'s attack');
  const sounds = player.sent.filter(([key]) => key === 'sendAreaSound').map(([, id, x, y, , , , range]) => [id, x, y, range]);
  assert.deepEqual(sounds, [[6475, 3550, 5413, 6]], 'one impact sound at the tile it lands on, range 6');
  const blasts = () => graphics.filter(([id]) => id !== 1446 && id !== 1447);
  assert.equal(blasts().length, 1, 'and the fireball’s blast once, without Aerial Assault');

  graphics.length = 0;
  player.sent.length = 0;
  room.aerialAssault = true;
  room.bombers();
  // Live pairs every bomber's 2148 with one of 2156-2159 on the same tile, delay 1, height 38 (243/930108
  // ticks 792, 804, 816, 828, 918, 930, 942 and 954, all eight), and nothing on the eight tiles round it.
  const [kamikaze, burst, ...rest] = blasts();
  assert.equal(rest.length, 0, 'two graphics for the event, where tsps drew one on all nine tiles');
  assert.equal(kamikaze[0], 2148);
  assert.ok([2156, 2157, 2158, 2159].includes(burst[0]), 'one of the four bursts');
  assert.deepEqual([burst[1], burst[2], burst[3], burst[4]], [kamikaze[1], kamikaze[2], 38, 1],
    'on the bomber’s tile, at its height, at delay 1');
  assert.equal(kamikaze[3], 38);
  assert.equal(graphics.length, 11, 'the nine shadows stay: only the blast is two');
  assert.equal(player.sent.filter(([key, id]) => key === 'sendAreaSound' && id === 6475).length, 1,
    'and one impact sound');
});

test('the bomber’s arc flies at live’s height, not four times it (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const player = roomPlayer('arc', 3550, 5410);
  const { room, Shared } = roomFixture(Kephri, 'SCABARAS_BOSS', [player]);
  const launched = [];
  t.mock.method(Shared, 'tileProjectile', (area, from, to, id, options) => { launched.push({ id, ...options }); return 4; });
  room.aerialAssault = false;
  room.raid.damageFactor = () => 1;
  room.raid.hitpointFactor = () => 1;
  room.raid.failTask = () => {};
  room.fireballHit = () => {};
  room.graphic = () => {};
  room.later = (ticks, action) => action();
  room.bombers();
  assert.equal(launched.length, 1, 'one bomber per player');
  assert.deepEqual([launched[0].startHeight * 4, launched[0].endHeight * 4], [450, 38],
    'the capture’s 450 to 38 on the wire');
});

test('an egg lands with its own sound, and a killed egg is gone the next tick (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const player = roomPlayer('egged', 3551, 5411);
  const { room } = roomFixture(Kephri, 'SCABARAS_BOSS', [player]);
  room.dung = new Set();
  room.eggs = new Set();
  player.sent.length = 0;
  room.placeEgg({ x: 3551, y: 5404 }, false);
  const egg = room.spawned.at(-1);
  assert.deepEqual(player.sent.filter(([key]) => key === 'sendAreaSound').map(([, id, x, y, , , , range]) => [id, x, y, range]),
    [[6446, 3551, 5404, 7]], '6446 at the tile it landed on, range 7');

  room.timed.length = 0;
  room.despawn = (npc) => room.deaths.push(npc);
  room.eggBroken(egg);
  assert.deepEqual(room.timed.map(({ ticks }) => ticks), [1], 'the egg leaves the tick after the hit');
  assert.ok(!room.eggs.has(egg), 'and is out of the room’s eggs at once');
  player.sent.length = 0;
  for (const { action } of [...room.timed]) action();
  assert.deepEqual(room.deaths, [egg], 'deleted, with no death animation (live: 3 of 3 samples)');
  assert.deepEqual(player.sent.filter(([key]) => key === 'sendAreaSound').map(([, id]) => id), [6479],
    'and 6479 where it stood');
});

test('a killed egg never runs the engine’s three-tick death (Kephri)', () => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const { room, hooks } = roomFixture(Kephri, 'SCABARAS_BOSS', []);
  room.despawn = () => {};
  room.eggs = new Set();
  const egg = npcStub(3551, 5404, 11728);
  egg.__toaEgg = 'plain';
  egg.__toaRoom = room;
  const event = { npc: egg, preventDeath: false };
  hooks.onNpcBeforeDeath(event);
  assert.equal(event.preventDeath, true, 'the room removes the egg itself, on the tick after the hit');
});

test('a sleep of 54 wakes 54 ticks after the downing, and the first swarm comes six (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const player = roomPlayer('timed', 3551, 5411);
  const { room, Shared } = roomFixture(Kephri, 'SCABARAS_BOSS', [player]);
  room.kephri = npcStub(3549, 5406, 11719);
  room.kephri.getMaxHitpoints = () => 410;
  room.medic = false;
  t.mock.method(Shared, 'tileProjectile', () => 0);
  t.mock.method(Shared.core().PathFinder, 'calculateEntityRoute', () => {});

  // The room's own two clocks from the downing tick on: the first iteration is the tick she goes
  // down on, which live counts as one of the sleep's own.
  const runSleep = () => {
    const swarms = [];
    let tick = -1;
    room.spawnSwarm = () => swarms.push(tick);
    room.kephri.seen.graphics.length = 0;
    do {
      tick++;
      room.tickShieldGraphic();
      room.tickShield();
    } while (!room.kephri.seen.graphics.includes(2144) && tick < 200);
    return { wake: tick, firstSwarm: swarms[0] };
  };

  room.phase = 0;
  room.onDowned();
  assert.deepEqual(runSleep(), { wake: 54, firstSwarm: 6 },
    'live wakes 51 ticks into a 51 sleep and its swarm lands six ticks in; the fitted 54 is kept, so 54');

  room.phase = 1;
  room.onDowned();
  assert.deepEqual(runSleep(), { wake: 51, firstSwarm: 6 },
    'the second sleep is the room’s fitted 51, and its swarm comes six ticks in as well');

  // The room's other armed countdowns follow the same rule.
  room.timed.length = 0;
  room.eggFuse = 0;
  room.dung = new Set();
  room.eggs = new Set();
  room.throwEggs();
  for (const { action } of [...room.timed]) action();
  assert.equal(room.eggFuse, 16, 'the eggs’ fuse armed to hatch on the 15th tick after the throw');

  room.phase = 0;
  const spitter = npcStub(3556, 5413, 11725);
  room.spawn = () => spitter;
  room.spawnOverlord('spitting');
  const spits = [];
  for (let tick = 0; tick <= 10; tick++) {
    room.timed.length = 0;
    spitter.seen.animations.length = 0;
    room.tickSpitter(spitter, spitter.__toaOverlord, [player]);
    if (spitter.seen.animations.includes(9588)) spits.push(tick);
  }
  assert.deepEqual(spits, [5, 8], 'the first spit five ticks after spawning, then every three');
});

test('the soldier heals seven ticks after spawning, then every five (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const player = roomPlayer('healed', 3551, 5411);
  const { room, Shared } = roomFixture(Kephri, 'SCABARAS_BOSS', [player]);
  room.kephri = npcStub(3549, 5405, 11720);
  room.phase = 1;
  room.shieldTicks = 50;
  room.kephri.getMaxHitpoints = () => 410;
  room.raid.failTask = () => {};
  const launched = [];
  t.mock.method(Shared, 'tileProjectile', (area, from, to, id) => { launched.push(id); return 6; });
  const soldier = npcStub(3556, 5407, 11724);
  room.spawn = () => soldier;
  room.spawnOverlord('soldier');

  // Its own ticks from the spawn tick on, counting the heals it actually starts.
  const run = (ticks) => {
    const heals = [];
    for (let tick = 0; tick < ticks; tick++) {
      launched.length = 0;
      room.tickSoldier(soldier, soldier.__toaOverlord, [player]);
      if (launched.length > 0) heals.push(tick);
      for (const { action } of room.timed.splice(0)) action();
    }
    return heals;
  };
  assert.deepEqual(run(23), [7, 12, 17, 22],
    'live’s 14 samples: the first heal seven ticks after spawning, then one every five, not six');
  assert.deepEqual(player.sent.filter(([key]) => key === 'sendAreaSound').map(([, id, x, y, , , delay, range]) => [id, x, y, delay, range]),
    Array.from({ length: 4 }, () => [[6427, 3556, 5407, 0, 9], [6462, 3551, 5408, 30, 9]]).flat(),
    'each at the soldier’s own tile, range 9, with 6462 at her centre 30 cycles on (live 27 of 27)');

  // Live sends 2150 only while she sleeps and only with room under the 115% cap: 14 projectiles for
  // its 14 heal splats, where tsps sent 4 more with nothing to heal (two at the cap, three after the
  // wake - four stray of its eighteen).
  room.kephri.getHitpoints = () => Math.floor(410 * 1.15);
  assert.deepEqual(run(30), [], 'nothing at the 115% cap');
  room.kephri.getHitpoints = () => 100;
  room.shieldTicks = 0;
  assert.deepEqual(run(30), [], 'and nothing after she wakes, though its second life outlasts the sleep');
  assert.equal(launched.length, 0, 'neither state sends a heal projectile');
});

test('the arcane scarab relocates without leaving the view (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const player = roomPlayer('watcher', 3551, 5411);
  const { room } = roomFixture(Kephri, 'SCABARAS_BOSS', [player]);
  const arcane = npcStub(3556, 5401, 11726);
  const state = { kind: 'arcane', chargeDelay: 0, charges: 0, tileIndex: 1, flying: 1, hits: 0 };
  player.sent.length = 0;
  room.tickArcane(arcane, state, [player]);
  assert.equal(arcane.seen.moved.length, 0, 'no moveTo: that is what dropped it from every view');
  assert.deepEqual(arcane.seen.teleports, [[3544, 5413]], 'a telejump to its next tile');
  assert.deepEqual(player.sent.filter(([key]) => key === 'sendAreaSound').map(([, id, , , , , , range]) => [id, range]),
    [[6482, 9]], 'with its relocation sound');
});

test('a swarm spawns from a band of four or five tiles, a trio on three in a row (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const { room } = roomFixture(Kephri, 'SCABARAS_BOSS', []);
  room.swarmPoint = 1;
  const band = new Set();
  for (let i = 0; i < 60; i++) for (const tile of room.swarmTiles(false)) band.add(`${tile.x},${tile.y}`);
  assert.deepEqual([...band].sort(), ['3559,5402', '3559,5403', '3559,5404', '3559,5405', '3559,5406'],
    'the east wall’s five tiles the capture uses, not three');
  for (let i = 0; i < 40; i++) {
    const trio = room.swarmTiles(true).map((tile) => tile.y).sort((a, b) => a - b);
    assert.deepEqual(trio, [trio[0], trio[0] + 1, trio[0] + 2], 'a trio sits on three consecutive tiles');
  }
});

test('a thrown player is busy while the dung lands, and the trail sounds tile by tile (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const player = roomPlayer('thrown', 3554, 5411);
  const { room, Shared } = roomFixture(Kephri, 'SCABARAS_BOSS', [player]);
  room.kephri = npcStub(3549, 5406, 11719);
  room.shieldTicks = 0;
  t.mock.method(Shared, 'floorFree', () => true);
  t.mock.method(Shared, 'knockback', () => {});
  player.sent.length = 0;
  room.dung = new Set();
  room.addDung = () => {};
  room.dungAttack(player);
  const varbits = player.sent.filter(([key]) => key === 'sendVarbit').map(([, id, value]) => [id, value]);
  const SharedBars = require('../plugins/minigames/toa/Shared.TombsOfAmascut').VARBIT;
  assert.deepEqual(varbits, [[SharedBars.BUSY, 1]], 'the client is busy on the throw tick');
  assert.deepEqual(player.sent.filter(([key]) => key === 'sendSound').map(([, id]) => id), [3201],
    'and the player hears live’s fly-back');
  assert.deepEqual(player.messages, ['@mes_hl_mag@Kephri throws you back!</col>'], 'in live’s colour form');
  assert.deepEqual(player.sent.filter(([key]) => key === 'sendAreaSound').map(([, id, x, y, , , delay, range]) => [id, x, y, delay, range])[0],
    [6442, 3551, 5408, 0, 9], 'the throw at her centre, range 9');

  // The two ticks of the throw: the trail’s graphic and its per-tile impact sound, then busy off.
  const scheduled = [...room.timed];
  player.sent.length = 0;
  for (const { action } of scheduled) action();
  const impacts = player.sent.filter(([key]) => key === 'sendAreaSound')
    .map(([, id, , , , , delay, range]) => [id, delay, range]).filter(([id]) => id === 6480);
  assert.ok(impacts.length >= 2, 'the trail lands tile by tile');
  assert.deepEqual(impacts.map(([, delay, range]) => [delay, range]),
    impacts.map(([, , range], index) => [17 + index * 10, range]), '17 client cycles out and ten apart, range 10');

  // `Shared.later` schedules on the task manager: the next tick on, the client is free, as live
  // clears it at four of its six throws.
  const { TaskManager } = require('../dist/plugins/PluginManager').PluginManager.getCoreApi();
  player.sent.length = 0;
  TaskManager.process();
  assert.deepEqual(
    player.sent.filter(([key, id]) => key === 'sendVarbit' && id === SharedBars.BUSY).map(([, , value]) => value), [0],
    'and the client is free the tick after the throw');
});

test('her shield takes splat 18 while its forms are up and the plain 16 when enraged (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const core = PluginManager.getCoreApi();
  const player = roomPlayer('splatted', 3551, 5411);
  const { room, hooks } = roomFixture(Kephri, 'SCABARAS_BOSS', [player]);
  room.kephri = npcStub(3549, 5406, 11719);
  room.kephri.__toaKephri = true;
  room.kephri.__toaRoom = room;
  room.shieldTicks = 0;
  const hitOf = (damage, mask = core.HitMask.RED) => {
    const part = new core.HitDamage(damage, mask);
    return { part, group: { getHits: () => [part], getAttacker: () => player, getTotalDamage: () => part.getDamage(), updateTotalDamage() {} } };
  };

  room.phase = 0;
  const shield = hitOf(12);
  hooks.onNpcHitModify({ npc: room.kephri, hit: shield.group });
  assert.equal(shield.part.getDamage(), 12, 'the hit still lands');
  assert.deepEqual([shield.part.getSplatType(true), shield.part.getSplatType(false)], [18, 19],
    'live’s 18 on the shielded form (82 samples), 19 for everyone else as the Nightmare pairs her shield');

  // A zero is the ordinary blocker splat the encoder already gives it (live: 12), not the shield's.
  const zero = hitOf(0, core.HitMask.BLUE);
  hooks.onNpcHitModify({ npc: room.kephri, hit: zero.group });
  assert.equal(zero.part.getSplatType(true), null, 'a zero keeps the hitmask’s own 12');

  // Asleep her shield takes nothing at all.
  room.shieldTicks = 10;
  const asleep = hitOf(30);
  hooks.onNpcHitModify({ npc: room.kephri, hit: asleep.group });
  assert.equal(asleep.part.getDamage(), 0, 'no damage lands while she sleeps');

  // The enrage form keeps the plain 16 the hitmask gives it (live: 18 samples).
  room.shieldTicks = 0;
  room.phase = 3;
  const enraged = hitOf(12);
  hooks.onNpcHitModify({ npc: room.kephri, hit: enraged.group });
  assert.equal(enraged.part.getSplatType(true), null, '11721 takes the ordinary damage splat');
});

test('the breaking hit only empties her bar; the down, the switch and the death are a tick later (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const player = roomPlayer('barred', 3551, 5411);
  const { room, hooks, Shared } = roomFixture(Kephri, 'SCABARAS_BOSS', [player]);
  room.kephri = npcStub(3549, 5406, 11719);
  room.kephri.__toaKephri = true;
  room.kephri.__toaRoom = room;
  room.phase = 0;
  room.shieldTicks = 0;
  room.medic = false;
  room.spawnOverlord = () => {};
  room.spawnSwarm = () => {};
  room.dungAttack = () => {};
  room.raid.hitpointFactor = () => 1;
  room.raid.failTask = () => {};

  const event = { npc: room.kephri, preventDeath: false };
  hooks.onNpcBeforeDeath(event);
  assert.equal(event.preventDeath, true, 'she stays where she fell');
  assert.equal(room.kephri.seen.untargetable, true, 'and is untargetable while her bar empties');
  assert.deepEqual(room.kephri.seen.forms, [], 'no new form on the hit tick');
  assert.deepEqual(room.kephri.seen.animations, [], 'and no stun: the hit tick goes out at fill 0 (live 73)');
  assert.equal(room.kephri.seen.hitpoints, undefined, 'nor is she raised back to 1 before the client sees the zero');
  assert.deepEqual(room.timed.map(({ ticks }) => ticks), [1], 'the down itself is armed for the next tick');

  // Whatever else lands in the hit tick, she goes down once.
  hooks.onNpcBeforeDeath({ npc: room.kephri, preventDeath: false });
  assert.deepEqual(room.timed.map(({ ticks }) => ticks), [1], 'one down, however many hits land');

  for (const { action } of [...room.timed]) action();
  assert.deepEqual(room.kephri.seen.animations, [9579], 'the stun at 74, not the hit tick');
  assert.deepEqual(room.kephri.seen.forms, [11720], 'with her asleep form');
  assert.equal(room.kephri.seen.hitpoints, 1, 'and the HUD hp 1 that comes with it');
  assert.equal(room.phase, 1);

  // The third shield: live takes bar 13 away at the switch and shows 21 only with the next hit.
  room.phase = 2;
  room.kephri.seen.bars.length = 0;
  room.kephri.seen.removedBars.length = 0;
  let hudPushes = 0;
  room.updateBossHud = () => hudPushes++;
  room.onDowned();
  assert.deepEqual(room.kephri.seen.removedBars, [13],
    'the shield’s bar goes out removed, the wire’s `headbar id=13 removed=true` at rel 399');
  assert.deepEqual(room.kephri.seen.bars, [{ id: 21, width: 140 }],
    'and the enraged type is only set, for the update her next hit brings (404)');
  assert.equal(room.kephri.seen.untargetable, false, 'she is attackable again in the final phase');
  assert.equal(hudPushes, 1, 'and the HUD is pushed its new colours on this tick');
});

test('the HUD bar is teal while her shield is up and the default once she is enraged (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const BossHud = require('../plugins/interface/BossHud.plugin');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const core = PluginManager.getCoreApi();
  const player = roomPlayer('hudded', 3551, 5411);
  const { room, Shared } = roomFixture(Kephri, 'SCABARAS_BOSS', [player]);
  const events = [];
  Shared.bind({ core, emitCustomEvent: (name, payload) => events.push([name, payload]) });
  delete room.hudValues;
  room.kephri = npcStub(3549, 5406, 11719);
  room.hudNpc = room.kephri;
  room.hudPlayers = new Set([player]);
  room.phase = 0;
  const { api, handlers } = handlerApi({ core });
  BossHud.register(api);
  const colours = () => player.sent.filter(([key]) => key === 'sendInterfaceColour').map(([, uid, colour]) => [uid, colour]);

  player.sent.length = 0;
  handlers.custom.get('boss-hud:update')(room.hudValues(player));
  assert.deepEqual(colours(), [[(303 << 16) | 14, 132], [(303 << 16) | 15, 623], [(303 << 16) | 16, 853]],
    'health_bar_back / sliding / remaining teal, as live sends them with 11719 and 11720 on screen');

  // The enrage switch pushes the default colours on its own tick.
  room.dungAttack = () => {};
  room.raid.hitpointFactor = () => 1;
  room.phase = 2;
  player.sent.length = 0;
  events.length = 0;
  room.onDowned();
  assert.deepEqual(events.map(([name]) => name), ['boss-hud:update'], 'one update event at the switch');
  handlers.custom.get('boss-hud:update')(events[0][1]);
  assert.deepEqual(colours().map(([, colour]) => colour), [25600, 576, 800],
    'back to the plugin’s own default from 11721, where live sends 121 times');
});

test('the dung trail follows live’s tiles, and the throw starts 5 cycles in facing its direction (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Location } = PluginManager.getCoreApi();
  const player = roomPlayer('dunged', 3553, 5411);
  const { room, Shared } = roomFixture(Kephri, 'SCABARAS_BOSS', [player]);
  t.mock.method(Shared, 'floorFree', () => true);
  const moves = [];
  t.mock.method(Shared, 'knockback', (thrown, dx, dy, options) => moves.push({ dx, dy, ...options }));
  const throwFrom = (x, y) => {
    player.getLocation = () => new Location(x, y, 0);
    room.kephri = npcStub(3549, 5406, 11719);
    room.shieldTicks = 0;
    room.dung = new Set();
    room.addDung = () => {};
    room.timed.length = 0;
    player.sent.length = 0;
    room.dungAttack(player);
    for (const { action } of [...room.timed]) action();
    const trail = player.sent.filter(([key]) => key === 'sendAreaSound').map(([, id, tx, ty]) => [id, tx, ty])
      .filter(([id]) => id === 6480).map(([, tx, ty]) => [tx, ty]);
    return { trail, move: moves.at(-1) };
  };

  // rel (2,3): shifted along x, exactly as live dungs the same tile in the same throw.
  const shifted = throwFrom(3553, 5411);
  assert.deepEqual(shifted.trail,
    [[3554, 5411], [3555, 5412], [3556, 5413], [3557, 5414], [3558, 5415], [3558, 5416]],
    'the start tile is not dunged and the one narrow-axis step comes last');
  assert.deepEqual(shifted.move, { dx: 5, dy: 5, ticks: 2, delay: 5, speed: 60, direction: 2 },
    'delay1 5, delay2 60 for five tiles, wire angle 0 (index 2) for a north-east throw');

  // rel (1,5): a cardinal throw is the straight line from the start tile, start included.
  const straight = throwFrom(3552, 5413);
  assert.deepEqual(straight.trail, [[3552, 5413], [3552, 5414], [3552, 5415], [3552, 5416]]);
  assert.deepEqual(straight.move, { dx: 0, dy: 3, ticks: 2, delay: 5, speed: 30, direction: 2 });

  // rel (2,2): a pure diagonal, the start tile included as live has it (5 of 5).
  const diagonal = throwFrom(3553, 5410);
  assert.deepEqual(diagonal.trail,
    [[3553, 5410], [3554, 5411], [3555, 5412], [3556, 5413], [3557, 5414], [3558, 5415], [3559, 5416]]);
  assert.deepEqual(diagonal.move, { dx: 6, dy: 6, ticks: 2, delay: 5, speed: 60, direction: 2 });
});

test('the exploding scarabs come only while she sleeps: four into each sleep (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const player = roomPlayer('bombed2', 3551, 5411);
  const { room } = roomFixture(Kephri, 'SCABARAS_BOSS', [player]);
  room.kephri = npcStub(3549, 5406, 11719);
  room.medic = false;
  room.spawnOverlord = () => {};
  room.spawnSwarm = () => {};
  room.fadeSwarm = () => {};

  const runSleep = (phase) => {
    room.phase = phase - 1;
    const fired = [];
    let tick = -1;
    room.onDowned();
    room.kephri.seen.graphics.length = 0;
    room.bombers = () => fired.push(tick);
    let wake = -1;
    do {
      tick++;
      room.tickBombers();
      room.tickShield();
    } while (!room.kephri.seen.graphics.includes(2144) && tick < 200);
    if (room.kephri.seen.graphics.includes(2144)) wake = tick;
    return { fired, wake };
  };

  // Live: the first bomber eight ticks into the sleep (74 -> 82, 200 -> 208), then every twelve, four
  // per sleep and none while she is up - 8 of 8.
  assert.deepEqual(runSleep(1), { fired: [8, 20, 32, 44], wake: 54 });
  assert.deepEqual(runSleep(2), { fired: [8, 20, 32, 44], wake: 51 }, 'the second sleep as well, not the first alone');

  // Awake, the countdown is gone: tsps used to send 14 of its 22 bombers outside the sleeps.
  room.bombers = () => assert.fail('no bomber lands while she is up');
  for (let tick = 0; tick < 40; tick++) room.tickBombers();
});

test('an egg takes the weapon’s own maximum, whatever the style (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const core = PluginManager.getCoreApi();
  const player = roomPlayer('egger', 3551, 5411);
  const { room, hooks } = roomFixture(Kephri, 'SCABARAS_BOSS', [player]);
  const egg = npcStub(3551, 5404, 11728);
  egg.__toaEgg = 'plain';
  egg.__toaRoom = room;
  const rollOf = (target, combatType) => ({ attacker: player, target, combatType, forceAccurate: false, forceMaxHit: false, bypassProtectionPrayer: false });

  const roll = rollOf(egg, core.CombatType.MAGIC);
  hooks.onCombatHitRoll(roll);
  assert.deepEqual([roll.forceAccurate, roll.forceMaxHit], [true, true],
    'the engine rolls the weapon’s own maximum: a powered staff’s selected spell gave 1 and the egg survived (2 of 2, Eye of Ayak)');

  const bodyguard = rollOf(npcStub(3556, 5407, 11724), core.CombatType.MELEE);
  hooks.onCombatHitRoll(bodyguard);
  assert.deepEqual([bodyguard.forceAccurate, bodyguard.forceMaxHit], [false, false], 'and an egg only');

  // The room no longer rewrites the damage itself: the roll decides what lands.
  const part = new core.HitDamage(1, core.HitMask.RED);
  hooks.onNpcHitModify({ npc: egg, hit: { getHits: () => [part], getAttacker: () => player, getTotalDamage: () => 1, updateTotalDamage() {} } });
  assert.equal(part.getDamage(), 1, 'the room’s old rewrite is gone');
});

test('each Kephri projectile goes out with live’s own progress (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const player = roomPlayer('progressive', 3551, 5411);
  const { room, Shared } = roomFixture(Kephri, 'SCABARAS_BOSS', [player]);
  room.kephri = npcStub(3549, 5406, 11719);
  room.shieldTicks = 0;
  room.aerialAssault = false;
  room.phase = 1;
  room.dung = new Set();
  room.eggs = new Set();
  room.raid.damageFactor = () => 1;
  room.raid.hitpointFactor = () => 1;
  room.raid.failTask = () => {};
  room.eggFuse = 0;
  const launched = [];
  t.mock.method(Shared, 'tileProjectile', (area, from, to, id, options) => { launched.push([id, options?.progress]); return 4; });
  t.mock.method(Shared.core().PathFinder, 'calculateEntityRoute', () => {});
  const progressOf = (id) => launched.filter(([got]) => got === id).map(([, progress]) => progress);

  room.regularAttack([player]);
  for (const { action } of [...room.timed.splice(0)]) action();
  room.bombers();
  room.throwEggs();
  // The soldier's heal only goes out while she sleeps.
  room.shieldTicks = 20;
  const soldier = npcStub(3556, 5407, 11724);
  room.tickSoldier(soldier, { kind: 'soldier', healTicks: 1 }, [player]);
  const spitter = npcStub(3556, 5413, 11725);
  room.tickSpitter(spitter, { kind: 'spitting', attackTicks: 1 }, [player]);

  // The encoder's default is 64, which every one of tsps's went out with.
  assert.deepEqual(progressOf(1481), [0], 'her rising fireball (live: 44 sends at progress 0)');
  assert.deepEqual(progressOf(2266), [0], 'the fall (41)');
  assert.deepEqual(progressOf(2147), [0], 'a bomber (8)');
  assert.deepEqual([...new Set([...progressOf(2164), ...progressOf(2165)])], [96], 'both eggs (21 and 13)');
  assert.deepEqual(progressOf(2150), [30], 'the soldier’s heal (14)');
  assert.deepEqual(progressOf(2152), [undefined], 'and the spitter keeps the encoder’s 64, as live sends it');
});

test('a memory plate turns for the tile the player ended the tick on, a tick later (Path of Scabaras)', (t) => {
  const Scabaras = require('../plugins/minigames/toa/Scabaras.TombsOfAmascut');
  const player = roomPlayer('runner', 3540, 5285);
  const { room } = roomFixture(Scabaras, 'SCABARAS_PUZZLE', [player]);
  Object.assign(room, {
    rotation: ['MEMORY', 'PILLAR', 'SUM', 'LIGHT'],
    completed: [false, false, false, false],
    sequence: [0, 1, 2, 3, 4], sequenceStep: 0, sequenceShown: -1,
    canUse: () => true,
    sum: 0, sumGoal: 30,
    scarabs: new Set(), scarabTicks: 99,
    stepTiles: new Map(),
    toggleLight: () => {},
  });
  const step = (x, y) => room.onStep(player, null, { getX: () => x, getY: () => y, getZ: () => 0 });
  const plates = () => room.objects.filter(([id]) => id === 45342).map(([, x, y]) => [x, y]);

  // A run of two tiles in one tick: the middle one (3540,5286) is a plate too.
  step(3540, 5286);
  step(3541, 5287);
  assert.deepEqual(plates(), [], 'nothing turns on the tick of the move');
  room.tick();
  assert.deepEqual(plates(), [[3541, 5287]],
    'only the tile they ended on, one tick later: live 89 of 89 activations and 0 of 60 mid-run passes');

  // The addition puzzle still counts every tile walked over, running included - a reading rather than a
  // measurement (the live raid kept for reference drew no sum puzzle).
  room.sum = 0;
  step(3557, 5284);
  assert.equal(room.sum, 1, 'a run’s middle tile counts at once there');
  step(3558, 5285);
  assert.equal(room.sum, 3, 'and the tile it ended on');
});

test('an egg pays 1x room points, as the Wiki’s default has it (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const core = PluginManager.getCoreApi();
  const player = roomPlayer('credited', 3551, 5411);
  const { room, Shared } = roomFixture(Kephri, 'SCABARAS_BOSS', [player]);
  // The real Room.spawn: Shared.api().spawnNpc is the only part of it that needs the world.
  Shared.bind({ core, emitCustomEvent: () => {}, spawnNpc: ({ id, x, y }) => npcStub(x, y, id) });
  Object.assign(room, {
    npcs: new Set(),
    eggs: new Set(),
    dung: new Set(),
    spawn: Raid.Room.prototype.spawn,
    raid: { players: [player], settings: { isActive: () => false }, pathLevels: [0, 0, 0, 0], area: { add() {}, detach() {} } },
  });
  room.placeEgg({ x: 3551, y: 5404 }, false);
  const egg = [...room.eggs][0];
  assert.ok(egg, 'the egg is spawned');
  assert.equal(egg.__toaPoints, 1,
    '1x, where the room spawned it at 0: the Wiki’s default for an NPC outside its multiplier table, and its damage counter counts an egg (105 in one live run)');
  assert.equal(room.pointsPerDamage(egg), 1, 'one room point per damage dealt to it');
});

test('her track starts with the challenge, as live’s does the tick after (Kephri)', (t) => {
  const Kephri = require('../plugins/minigames/toa/Kephri.TombsOfAmascut');
  // The real hand-off: the raid area asks the player's room once a tick (P6's TombsOfAmascutArea).
  const { raid } = raidFixture(t, [raidPlayer('listener')], { def: { key: 'SCABARAS_BOSS', spawn: { x: 3549, y: 5406, z: 0 } } });
  const player = raid.players[0];
  const { room } = roomFixture(Kephri, 'SCABARAS_BOSS', [player]);
  // The raid disposes its rooms after the test, so give it the two collections a room's teardown walks.
  Object.assign(room, { npcs: new Set(), objects: new Map() });
  raid.rooms.set(room.key, room);

  room.stage = 'idle';
  assert.equal(raid.area.getMusicTrack(player), 730,
    'toa_ambience before the challenge, named out loud: her arena’s map area is already toa_boss_kephri');
  room.stage = 'started';
  assert.equal(raid.area.getMusicTrack(player), 737,
    'toa_boss_kephri from the challenge start: live goes 706 -> 707, the manager’s own tick of delay');
  room.stage = 'completed';
  assert.equal(raid.area.getMusicTrack(player), 730, 'and the ambience is back once the room completes');
});

test('the Path of Scabaras plays its own track from the challenge start (Path of Scabaras)', (t) => {
  const Scabaras = require('../plugins/minigames/toa/Scabaras.TombsOfAmascut');
  const { raid } = raidFixture(t, [raidPlayer('listener')]);
  const player = raid.players[0];
  const { room } = roomFixture(Scabaras, 'SCABARAS_PUZZLE', [player]);
  Object.assign(room, { npcs: new Set(), objects: new Map(), scarabs: new Set() });
  raid.rooms.set(room.key, room);

  room.stage = 'idle';
  assert.equal(raid.area.getMusicTrack(player), 730,
    'toa_ambience before the challenge, named out loud: the path’s map area is toa_path_scabaras already');
  room.stage = 'started';
  assert.equal(raid.area.getMusicTrack(player), 738,
    'toa_path_scabaras from the start: live sends it with 601’s "Challenge started: Path of Scabaras."');
  room.stage = 'completed';
  assert.equal(raid.area.getMusicTrack(player), 730, 'and the ambience comes back with the room done (live 694)');
});
})();
(() => {

// ------------------------------------------------------- Path of Crondis and Zebak

/**
 * A room module's own class and the hooks it registered, run against the real prototype. `core` may
 * be overridden where a test needs the map's clipping to say something (the dust, the pools).
 */
function roomUnit(modulePath, key, core = null) {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  CachePipeline.initialize();
  const bound = core ?? PluginManager.getCoreApi();
  Shared.bind({ core: bound, emitCustomEvent: () => {} });
  const registered = new Map();
  const hooks = {};
  const original = State.registerRoom;
  State.registerRoom = (roomKey, roomClass) => {
    registered.set(roomKey, roomClass);
    original(roomKey, roomClass);
  };
  const noop = () => {};
  const api = new Proxy({ core: bound, emitCustomEvent: noop }, {
    get: (target, name) => (name in target ? target[name] : (...args) => {
      if (typeof name === 'string' && name.startsWith('on')) hooks[name] = args;
      return noop();
    }),
  });
  try {
    require(modulePath)(api);
  } finally {
    State.registerRoom = original;
  }
  const Room = registered.get(key);
  assert.ok(Room, `${key} is registered`);
  return { Room, hooks, Shared, core: bound };
}

/** A player a room can read: its tile, its packets, the pose it holds and what hits it took. */
function roomPlayerSeen(name, x, y) {
  const { Location } = require('../dist/plugins/PluginManager').PluginManager.getCoreApi();
  const player = boardPlayer(name, { x, y });
  const seen = { animations: [], graphics: [], hits: 0, splats: [], drains: [] };
  return Object.assign(player, {
    seen,
    isPlayer: () => true,
    getLocation: () => new Location(x, y, 0),
    getSize: () => 1,
    getHitpoints: () => 99,
    getBlockAnim: () => 424,
    getPrayerActive: () => [],
    performAnimation: (animation) => seen.animations.push(animation.getId()),
    performGraphic: (graphic) => seen.graphics.push(graphic.getId()),
    showHitsplat: (amount, splat) => seen.splats.push([amount, splat]),
    getCombat: () => ({ reset() {}, getTarget: () => null, getHitQueue: () => ({ addPendingDamage: (list) => { seen.hits += list.reduce((sum, hit) => sum + hit.getDamage(), 0); } }) }),
    getSkillManager: () => ({ decreaseCurrentLevel: (skill, amount) => seen.drains.push([skill, amount]), getCurrentLevel: () => 99, getMaxLevel: () => 99, getCombatLevel: () => 126 }),
  });
}

/** An NPC a room can read and move: what it showed, where it went and what it took. */
function roomNpcSeen(id, x, y) {
  const { Location } = require('../dist/plugins/PluginManager').PluginManager.getCoreApi();
  const seen = { animations: [], graphics: [], transforms: [], slides: [], glides: [], angles: [], teleports: [], steps: [], faced: [], bars: [], hits: 0, splats: [] };
  const npc = {
    id, seen,
    __toa: true,
    getIndex: () => 1,
    getId: () => id,
    getSize: () => 1,
    isPlayer: () => false,
    isRegistered: () => true,
    getLocation: () => npc.where,
    getHitpoints: () => npc.hp,
    getMaxHitpoints: () => npc.max,
    setHitpoints: (value) => { npc.hp = value; },
    setMaxHitpoints: (value) => { npc.max = value; },
    hp: 150, max: 150,
    where: new Location(x, y, 0),
    getMovementQueue: () => ({ size: () => 0, setBlockMovement() {}, reset() {}, addSteps: (tile) => seen.steps.push([tile.getX(), tile.getY()]) }),
    getCombat: () => ({
      reset() {}, getTarget: () => null, attack() {},
      getHitQueue: () => ({
        addPendingDamage: (list) => {
          seen.hits += list.reduce((sum, hit) => sum + hit.getDamage(), 0);
          for (const hit of list) seen.splats.push([hit.getDamage(), hit.getSplatType?.(true) ?? null]);
        },
      }),
    }),
    performAnimation: (animation) => seen.animations.push(animation.getId()),
    performGraphic: (graphic) => seen.graphics.push(graphic.getId()),
    setNpcTransformationId: (id) => seen.transforms.push(id),
    getNpcTransformationId: () => seen.transforms.at(-1) ?? -1,
    setUntargetable() {}, setFlag() {},
    setPositionToFace: (tile) => seen.faced.push([tile.getX(), tile.getY()]),
    holdFaceTile: (tile) => seen.faced.push([tile.getX(), tile.getY()]),
    // The engine snaps a telejump, glides an exact move, and both land the NPC at once.
    telejump: (tile) => { npc.where = tile; seen.teleports.push([tile.getX(), tile.getY()]); },
    teleportInView: (tile) => { npc.where = tile; seen.teleports.push([tile.getX(), tile.getY()]); },
    exactMove: (tile, options) => {
      seen.glides.push({ from: [npc.where.getX(), npc.where.getY()], to: [tile.getX(), tile.getY()], ...options });
      npc.where = tile;
      seen.slides.push([tile.getX(), tile.getY()]);
    },
    setFaceAngle: (angle) => { npc.faceAngle = angle; seen.angles.push(angle); },
    setHealthBar: (bar) => seen.bars.push(bar),
    showHitsplat: (amount, splat) => seen.splats.push([amount, splat]),
  };
  return npc;
}

/** "later(n)" fires n ticks after the tick that registered it, nesting included (pinned above). */
function roomTicks() {
  const pending = [];
  return {
    current: 0,
    pending,
    later(ticks, action) {
      pending.push({ at: this.current + ticks, action });
      return { stop() {} };
    },
    run(limit = 500) {
      let ran = 0;
      while (pending.length > 0 && ran++ < limit) {
        pending.sort((a, b) => a.at - b.at);
        const next = pending.shift();
        this.current = next.at;
        next.action();
      }
    },
  };
}

/** A core whose clipping says exactly what the test needs (the rooms ask `Shared.floorFree`). */
function clippedCore(blocked = []) {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const core = PluginManager.getCoreApi();
  const walls = new Set(blocked.map(([x, y]) => `${x},${y}`));
  return { ...core, RegionManager: { ...core.RegionManager, blocked: (location) => walls.has(`${location.getX()},${location.getY()}`) } };
}

/** A room that runs the traps for one player who stands on `now` and ended the last tick on `last`. */
function trapRoom(Room, player, last) {
  const tile = last ?? { getX: () => player.getLocation().getX(), getY: () => player.getLocation().getY() };
  return Object.assign(Object.create(Room.prototype), {
    recentHits: new Map(), water: new Map(), acid: [], steps: new Map(),
    raid: { failTask() {}, member: () => ({ lastTile: tile }) },
    challengePlayers: () => [player], maxHit: (base) => base,
    soundAt() {}, areaSound() {}, animateLoc() {}, later() {},
  });
}

test('a spear hurts its own row from the spear tile to two tiles past it', () => {
  const { Room } = roomUnit('../plugins/minigames/toa/Crondis.TombsOfAmascut', 'CRONDIS_PUZZLE');
  // The room at x 3925: its west spear tiles are x 3927 on rows 5293, 5295 .. 5301 and its east spear tiles
  // x 3929 on rows 5294, 5296 .. 5302; the corridor runs 3927..3931.
  const hitsAt = (x, y) => {
    const player = roomPlayerSeen('c', x, y);
    const room = trapRoom(Room, player);
    for (let phase = 0; phase < 10; phase++) {
      player.seen.hits = 0;
      room.tickSpears(phase);
      if (player.seen.hits > 0) return true;
    }
    return false;
  };
  assert.deepEqual([3929, 3930, 3931].map((x) => hitsAt(x, 5296)), [true, true, true], 'east spear tile and the two tiles past it');
  assert.equal(hitsAt(3928, 5296), false, 'behind the east spear tile');
  assert.deepEqual([3927, 3928, 3929].map((x) => hitsAt(x, 5295)), [true, true, true], 'west spear tile and the two tiles past it');
  assert.deepEqual([3926, 3930, 3931].map((x) => hitsAt(x, 5295)), [false, false, false], 'behind it, and beyond its reach');
  assert.deepEqual([5295, 5297].map((y) => hitsAt(3930, y)), [false, false], 'the rows beside an east spear row are not hurt by it');
  assert.equal(hitsAt(3929, 5292), false, 'a y no trap row is on');
  assert.equal(hitsAt(3945, 5296), true, 'the other corridor: x 3943 + 2 on the east row at x 3939');
});

test('the traps read the tile the player ended the previous tick on', () => {
  // On the real World the palm runs the room's tick before any player moves, so `getLocation()` is that tile too; the
  // room reads `lastTile`, which this pins, so it holds whichever mobile runs the tick (here the player has moved).
  const { Room } = roomUnit('../plugins/minigames/toa/Crondis.TombsOfAmascut', 'CRONDIS_PUZZLE');
  const at = (x, y) => ({ getX: () => x, getY: () => y });
  const spearHits = (now, last) => {
    const player = roomPlayerSeen('c', ...now);
    const room = trapRoom(Room, player, at(...last));
    for (let phase = 0; phase < 10; phase++) {
      player.seen.hits = 0;
      room.tickSpears(phase);
      if (player.seen.hits > 0) return true;
    }
    return false;
  };
  assert.equal(spearHits([3930, 5300], [3930, 5296]), true, 'it ended the last tick on the row, a run has taken it off since');
  assert.equal(spearHits([3930, 5296], [3930, 5297]), false, 'it only just stepped onto the row');

  // A trail from the north base (3929, 5303) running south reaches (3929, 5300) at born + 4 + floor(3 / 3) = 5.
  const trail = { x: 3929, y: 5303, north: false, born: 0 };
  const acidHits = (now, last, tick) => {
    const player = roomPlayerSeen('c', ...now);
    const room = trapRoom(Room, player, at(...last));
    room.checkAcid(player, trail, tick);
    return player.seen.hits > 0;
  };
  assert.equal(acidHits([3929, 5298], [3929, 5300], 5), true, 'the acid is on the tile it stood on');
  assert.equal(acidHits([3929, 5300], [3929, 5297], 5), false, 'not on the tile it has run to');
});

test('a spear hurts a run’s middle tile, a tick after the run starts or ends', () => {
  const { Room, Shared, core } = roomUnit('../plugins/minigames/toa/Crondis.TombsOfAmascut', 'CRONDIS_PUZZLE');
  const { Location } = core;
  let cycle = 0;
  // The steps are kept by Shared.cycle(); bind a clock this test moves one tick at a time.
  Shared.bind({ core: { ...core, World: { getProcessCycle: () => cycle } }, emitCustomEvent: () => {} });
  const at = (x, y) => new Location(x, y, 0);
  const room = (member) => Object.assign(Object.create(Room.prototype), {
    recentHits: new Map(), water: new Map(), acid: [], steps: new Map(), maxHit: (base) => base,
    raid: { failTask() {}, member }, soundAt() {}, areaSound() {}, later() {},
  });

  // The tiles one spear check reads: the tile the player ended the previous tick on, and the middle tile of a run.
  // `entered` holds the tiles stepped on each tick before the check (null: no step, so the player stood still).
  const caughtTiles = (entered) => {
    const player = roomPlayerSeen('c', 3933, 5296);         // spear 3929 + 4: out of reach itself
    const standing = { lastTile: at(3933, 5296) };
    const subject = room(() => standing);
    entered.forEach((steps, index) => {
      cycle = 400 + index;
      for (const [x, y] of steps ?? []) subject.onStep(player, at(3933, 5296), at(x, y));
    });
    cycle = 400 + entered.length;
    return subject.spearTiles(player).map((tile) => `${tile.getX()},${tile.getY()}`);
  };
  const base = '3933,5296';
  assert.deepEqual(caughtTiles([[[3931, 5296], [3932, 5296]]]), [base, '3931,5296'],
    'the middle tile of a run that started last tick, at spear+2 and inside the reach');
  assert.deepEqual(caughtTiles([null, [[3931, 5296], [3932, 5296]]]), [base, '3931,5296'],
    'it counts the tick the run happens, not the tick it lands on');
  assert.deepEqual(caughtTiles([[[3931, 5296], [3932, 5296]], null]), [base, '3931,5296'],
    'and one tick later again, once the run has ended');
  assert.deepEqual(caughtTiles([[[3929, 5296], [3930, 5296]], [[3931, 5296], [3932, 5296]], null]), [base, '3931,5296'],
    'a run’s last tick counts even when it started earlier (227/01838 tick 228)');
  assert.deepEqual(caughtTiles([[[3927, 5296], [3928, 5296]], [[3929, 5296], [3930, 5296]], null]), [base, '3929,5296'],
    'the spear tile itself, the tile the run stopped on being cold');
  assert.deepEqual(caughtTiles([[[3929, 5296], [3930, 5296]], [[3931, 5296], [3932, 5296]]]), [base],
    'a run’s middle tick: neither its start nor its end, so nothing counts');
  assert.deepEqual(caughtTiles([null, [[3931, 5296]]]), [base], 'not a two-tile step: a walk has no middle tile');

  /** Plays `ticks` ticks of a room for one player and returns the cycles a spear hurt on and those it fired on. */
  const play = (first, start, ticks, move) => {
    const hits = [], fires = [];
    let pos = { ...start }, last = { ...start };
    const player = roomPlayerSeen('c', start.x, start.y);
    player.getLocation = () => at(pos.x, pos.y);
    const subject = room(() => ({ get lastTile() { return at(last.x, last.y); } }));
    // The east spear of the row at 5296: the runs below cross it.
    subject.animateLoc = (id, tile, face, animation) => {
      if (animation === 9565 && tile.x === 3929 && tile.y === 5296) fires.push(cycle);
    };
    Object.assign(subject, { challengePlayers: () => [player] });
    for (let i = 0; i < ticks; i++) {
      cycle = first + i;
      player.seen.hits = 0;
      subject.tickSpears(cycle % 10);        // the room ticks, then the tick's steps are reported, as the raid does
      if (player.seen.hits > 0) hits.push(cycle);
      const to = move(i);
      if (to) {
        const dx = Math.sign(to.x - pos.x), dy = Math.sign(to.y - pos.y);
        const steps = [{ x: pos.x + dx, y: pos.y + dy }];
        if (steps[0].x !== to.x || steps[0].y !== to.y) steps.push(to);
        for (const step of steps) subject.onStep(player, at(pos.x, pos.y), at(step.x, step.y));
        last = pos; pos = { ...to };
      } else last = pos;
    }
    return { hits, fires };
  };

  // (3930,5295) is out of reach of the row's spears (x 3927 reaches 3927..3929) and so is (3930,5297).
  const still = play(0, { x: 3930, y: 5295 }, 10, () => null);
  assert.deepEqual(still.hits, [], 'standing a row below is never hurt');
  assert.equal(still.fires.length, 1, 'the east spear of the row at 5296 fires once a cycle');
  const fire = still.fires[0] % 10;

  // The run starts on the tick the spear fires, so the check that sees its middle tile is the spear's +1 tick.
  const run = play(100, { x: 3930, y: 5295 }, 20, (i) => (i === fire ? { x: 3930, y: 5297 } : null));
  assert.deepEqual(run.hits, [100 + fire + 1], 'the tile the run passed through hurts one tick after the run');
  const far = play(200, { x: 3931, y: 5295 }, 20, (i) => (i === fire ? { x: 3931, y: 5297 } : null));
  assert.deepEqual(far.hits, [200 + fire + 1], 'and the spear’s +2 tile counts too');
});

test("a trap's hit plays the pose of what the player is holding", () => {
  const { Room } = roomUnit('../plugins/minigames/toa/Crondis.TombsOfAmascut', 'CRONDIS_PUZZLE');
  const player = roomPlayerSeen('c', 3941, 5297);
  const room = Object.assign(Object.create(Room.prototype), {
    recentHits: new Map(), water: new Map([[player, 100]]), raid: { failTask() {} },
    maxHit: (base) => base, later() {},
  });
  room.trapHit(player, 'spear');
  assert.deepEqual(player.seen.animations, [424], 'the equipped block pose, as 52 live trap hits play');
  assert.ok(player.seen.hits > 0, 'and it still hurts');
});

test('the Water option on the palm resolves a tick later than using the container does', () => {
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const { hooks, Room } = roomUnit('../plugins/minigames/toa/Crondis.TombsOfAmascut', 'CRONDIS_PUZZLE');
  const watered = [];
  const queued = [];
  const room = Object.assign(Object.create(Room.prototype), {
    destroyed: false,
    waterPalm: (player) => watered.push(player.name),
    later: (ticks, action) => queued.push({ ticks, action }),
  });
  const original = Raid.roomOf;
  Raid.roomOf = () => room;
  try {
    const player = boardPlayer('c', { x: 3933, y: 5280 });
    const palm = hooks.onNpcInteraction[1];
    palm.Water({ player });
    assert.deepEqual(watered, [], 'the click waters nothing on its own tick');
    assert.equal(queued.length, 1, 'it is queued a tick behind');
    assert.equal(queued[0].ticks, 1);
    queued[0].action();
    assert.deepEqual(watered, ['c'], 'and waters on the next');
    hooks.onItemOnNpc[0]({ player, itemId: 27295, target: { __toaPalm: true }, handled: false });
    assert.deepEqual(watered, ['c', 'c'], 'the container on the palm is still immediate');
  } finally {
    Raid.roomOf = original;
  }
});

test('a container is taken with the reach for it by hand, and without it by Telekinetic Grab', () => {
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const { hooks, Room } = roomUnit('../plugins/minigames/toa/Crondis.TombsOfAmascut', 'CRONDIS_PUZZLE');
  const original = Raid.roomOf;
  Raid.roomOf = () => Object.assign(Object.create(Room.prototype), { destroyed: false, isCompleted: () => false });
  try {
    const animations = (source) => {
      const player = roomPlayerSeen('c', 3940, 5300);
      const taken = [], played = [];
      player.getInventory = () => ({ contains: () => false, getFreeSlots: () => 28, adds: (id) => taken.push(id) });
      player.performAnimation = () => played.push('reach');
      hooks.onGroundItemPickup[0]({ player, source, groundItem: { getItem: () => ({ getId: () => 27295 }) }, handled: false });
      assert.deepEqual(taken, [27295], source);
      return played;
    };
    assert.deepEqual([animations('pickup'), animations('telegrab')], [['reach'], []]);
  } finally {
    Raid.roomOf = original;
  }
});

test('a spill is a filtered spam line, as live sends it in ten of ten captures', () => {
  const { Room, core } = roomUnit('../plugins/minigames/toa/Crondis.TombsOfAmascut', 'CRONDIS_PUZZLE');
  const player = roomPlayerSeen('c', 3940, 5300);
  const room = Object.assign(Object.create(Room.prototype), {
    water: new Map([[player, 100]]), later() {}, raid: { failTask() {} },
  });
  room.spill(player);
  const typed = player.sent.filter(([name]) => name === 'sendTypedMessage');
  assert.deepEqual(typed, [['sendTypedMessage', core.ChatType.SPAM, 'Water spills out of your container.']]);
  assert.equal(room.waterOf(player), 50, 'half of it goes');
});

test('a crocodile bites someone carrying water, then the palm, then someone without a container who hit it', () => {
  const { Room, Shared, core } = roomUnit('../plugins/minigames/toa/Crondis.TombsOfAmascut', 'CRONDIS_PUZZLE');
  const { Location } = core;
  const player = roomPlayerSeen('c', 3934, 5280);
  let holding = true;
  player.getInventory = () => ({ contains: (id) => holding && id === 27295 });
  const calls = [];
  let target = null;
  const crocodile = {
    getHitpoints: () => 100, isRegistered: () => true,
    getLocation: () => new Location(3933, 5278, 0), getSize: () => 1,
    performAnimation() {}, setPositionToFace() {},
    __toaCrocodile: { attackTicks: 0, wakeAt: 0, attackers: new Set([player]) },
    getCombat: () => ({ getTarget: () => target, reset: () => { target = null; calls.push('reset'); },
      attack: (who) => { target = who; calls.push('attack'); } }),
  };
  const room = Object.assign(Object.create(Room.prototype), {
    crocodiles: new Set([crocodile]), water: new Map(), watered: 0, teamSize: 1,
    challengePlayers: () => [player], later() {}, soundAt() {}, palmSplat() {}, updatePalm() {},
    raid: { failTask() {} },
    palm: { getLocation: () => new Location(3934, 5278, 0) },
  });

  // The third attempt of a live room: no water anywhere, the player holding an empty container one tile off the
  // crocodile for 258 ticks, and it never bites, even after being hit ten times: it turns to face them and resets.
  calls.length = 0;
  target = player;
  room.tickCrocodiles();
  assert.deepEqual(calls, ['reset'], 'an empty container is safe even after hitting it');

  // The Wiki's third target: no container at all, and it hit the crocodile.
  calls.length = 0;
  holding = false;
  target = player;
  room.tickCrocodiles();
  assert.deepEqual(calls, [], 'without a container, the one who hit it is kept');
  crocodile.__toaCrocodile.attackers.clear();
  room.tickCrocodiles();
  assert.deepEqual(calls, ['reset'], 'but not someone who never hit it');
  holding = true;

  // Carrying water is what it goes for.
  calls.length = 0;
  room.water.set(player, 25);
  room.tickCrocodiles();
  assert.deepEqual(calls, ['attack'], 'a player with water in reach is attacked');

  // Nobody carries any but the palm holds water: it leaves the player and drinks from the palm instead.
  calls.length = 0;
  room.water.set(player, 0);
  room.watered = 40;
  room.palm = { getLocation: () => new Location(3934, 5278, 0), getSize: () => 2 };
  room.tickCrocodiles();
  assert.deepEqual(calls, ['reset'], 'the player is dropped, then the palm is bitten');
  assert.ok(40 - room.watered >= 2 && 40 - room.watered <= 5, 'a bite of 2 to 5');

  // The combat method refuses the swing too, so a target the engine set when the player hit it never lands a bite.
  const methods = [];
  require('../plugins/minigames/toa/Crondis.TombsOfAmascut')(new Proxy({
    core: Shared.api().core,
    registerNpcCombatMethodProvider: (_ids, method) => methods.push(method),
  }, { get: (api, name) => (name in api ? api[name] : () => {}) }));
  const method = new methods[0]();
  const biter = { __toaRoom: room, __toaCrocodile: { attackers: new Set([player]) } };
  room.water.set(player, 0);
  holding = true;
  assert.equal(method.canAttack(biter, player), false, 'an empty container cannot be swung at, hit or not');
  room.water.set(player, 1);
  assert.equal(method.canAttack(biter, player), true, 'one carrying any water can');
  room.water.set(player, 0);
  holding = false;
  assert.equal(method.canAttack(biter, player), true, 'and so can one without a container who hit it');
  biter.__toaCrocodile.attackers.clear();
  assert.equal(method.canAttack(biter, player), false, 'but not one who never did');
});

test('a trap or a bite takes half the water, the larger half staying, a bite silently, both costing Perfect Crondis', () => {
  const { Room } = roomUnit('../plugins/minigames/toa/Crondis.TombsOfAmascut', 'CRONDIS_PUZZLE');
  const player = roomPlayerSeen('c', 3934, 5280);
  const failed = [];
  const room = Object.assign(Object.create(Room.prototype), {
    water: new Map([[player, 25]]), later: (_ticks, run) => run(), raid: { failTask: (task) => failed.push(task) },
  });
  room.halveWater(player);
  assert.equal(room.waterOf(player), 13, 'a bite: half of 25 goes and the larger half stays, as live shows 25 % -> 13 %');
  assert.deepEqual(player.sent, [], 'no spill line and no sound');
  assert.deepEqual(failed, ['Perfect Crondis'], 'the Wiki fails the task on anyone losing water');
  room.water.set(player, 13);
  room.spill(player);
  assert.equal(room.waterOf(player), 7, 'a trap’s hit keeps the larger half too');
  assert.equal(player.sent.filter(([name]) => name === 'sendTypedMessage').length, 1, 'and says it');
  // Live: a player filled once takes 21 trap hits, each with its spill line, before filling again.
  room.water.set(player, 100);
  player.sent.length = 0;
  for (let hit = 0; hit < 21; hit++) room.spill(player);
  assert.equal(player.sent.filter(([name]) => name === 'sendTypedMessage').length, 21, 'every one of 21 hits still spills');
  assert.equal(room.waterOf(player), 1, 'the container is never emptied this way');
});

test('a crocodile takes 2 to 5 from a solo palm, not 3 to 5', () => {
  const { Room, Shared } = roomUnit('../plugins/minigames/toa/Crondis.TombsOfAmascut', 'CRONDIS_PUZZLE');
  const room = Object.assign(Object.create(Room.prototype), {
    watered: 100, teamSize: 1, raid: { failTask() {} }, palmSplat() {}, updatePalm() {},
  });
  const random = Shared.random;
  try {
    Shared.random = (low) => low;
    room.biteFromPalm();
    assert.equal(room.watered, 98, 'the lowest bite is 2 (31 live bites: 2 x10, 3 x7, 4 x9, 5 x5)');
    Shared.random = (_low, high) => high;
    room.watered = 100;
    room.biteFromPalm();
    assert.equal(room.watered, 95, 'and the highest 5');
  } finally {
    Shared.random = random;
  }
});

test("a roar's pools are the iteration's fixed tiles, wherever its rocks fell", () => {
  const { Room, Shared } = roomUnit('../plugins/minigames/toa/Zebak.TombsOfAmascut', 'CRONDIS_BOSS', clippedCore());
  const original = Shared.tileProjectile;
  const thrown = [];
  Shared.tileProjectile = (area, from, to, id) => { thrown.push({ id, tile: [to.getX(), to.getY()] }); return 5; };
  try {
    const room = Object.assign(Object.create(Room.prototype), {
      roarsDone: 0, boulders: [], jugs: new Set(), later() {}, soundAt() {}, raid: { area: {}, players: [], failTask() {} },
      freeTiles: () => [],
      pickBoulders: () => [{ x: 3927, y: 5406 }, { x: 3927, y: 5408 }, { x: 3929, y: 5407 }],
    });
    room.throwBoulders();
  } finally {
    Shared.tileProjectile = original;
  }
  // At 1431 of the reference raid the first roar's sounded pools are exactly these six (plus nine at random),
  // and the tiles east of its three rocks are wet only a tick later, by the pools' own spread.
  const pools = thrown.filter(({ id }) => id !== 2172 && id !== 2173).map(({ tile }) => tile.join(',')).sort();
  assert.deepEqual(pools, ['3929,5406', '3929,5409', '3929,5412', '3931,5405', '3931,5408', '3931,5411'],
    'the six fixed tiles, and none of the tiles behind a rock');
});

test("the Great Roar plays live's ten audible sounds", () => {
  const { Room } = roomUnit('../plugins/minigames/toa/Zebak.TombsOfAmascut', 'CRONDIS_BOSS');
  const player = roomPlayerSeen('c', 3930, 5408);
  const queue = roomTicks();
  const sounds = [];
  const room = Object.assign(Object.create(Room.prototype), {
    boulders: [], jugs: new Set(), busy: false, roaring: false, attackTicks: 0, roarsDone: 0, attackSpeed: 6,
    challengePlayers: () => [player], later: queue.later.bind(queue),
    throwBoulders: () => true, screamDust() {}, scream() {}, graphic() {}, shakeCameras() {},
    zebak: roomNpcSeen(11730, 3918, 5404), tail: roomNpcSeen(11731, 3909, 5403),
    soundAll: (id, delay = 0) => sounds.push([id, delay]),
  });
  room.boulderSpecial();
  queue.run();
  const ids = sounds.map(([id]) => id);
  for (const id of [5860, 5836, 5845, 5904, 5838, 5851, 5863, 5829, 5881, 5888]) {
    assert.ok(ids.includes(id), `${id} is a sound of the roar`);
  }
  // Live's 4089 with each tremor is `loops=0`, which the client never plays.
  for (const id of [5829, 5881, 5888]) assert.deepEqual(sounds.find(([sent]) => sent === id), [id, 1], `${id} at delay 1`);
  assert.ok(!ids.includes(4089), 'the silent synth is not sent');
  assert.equal(sounds.length, 10, 'the seven at the scream and the three tremors');
});

test('blood spells start at S+40 and a special does not pause them', () => {
  const { Room } = roomUnit('../plugins/minigames/toa/Zebak.TombsOfAmascut', 'CRONDIS_BOSS');
  const player = roomPlayerSeen('c', 3930, 5408);
  const casts = [];
  const room = Object.assign(Object.create(Room.prototype), {
    lastPhase: false, attackSpeed: 6, bloodTicks: -1, busy: true, attackTicks: 999,
    swimmers: new Map(), clouds: new Set(), poison: new Map(), activePoison: new Set(), acidRamp: new Map(),
    raid: {
      area: {}, scale() {}, players: [player], failTask() {}, completeTask() {},
      settings: { isActive: (key) => key === 'NOT_JUST_A_HEAD' },
    },
    zebak: roomNpcSeen(11730, 3918, 5404),
    spawnCrocodiles() {}, openBossHud() {}, spawn() { return null; }, setObject() {},
    challengePlayers: () => [player], tickCrocodiles() {}, tickBleeding() {}, tickPoison() {},
    tickJugs() {}, tickWaves() {}, tickClouds() {}, isStarted: () => true,
    bloodSpell: () => casts.push('cast'),
    pathLevel: () => 2, def: { spawn: { z: 0 } },
  });
  room.onStart();
  for (let tick = 1; tick < 40; tick++) room.tick();
  assert.deepEqual(casts, [], 'nothing before S+40');
  room.tick();
  assert.deepEqual(casts, ['cast'], 'S+40, with a special holding him throughout');
  assert.equal(room.bloodTicks, 45, 'and the fit\'s interval after it');
});

test('a blood barrage shows its heal on him, as a splat worth twice what landed', () => {
  const { Room } = roomUnit('../plugins/minigames/toa/Zebak.TombsOfAmascut', 'CRONDIS_BOSS');
  const player = roomPlayerSeen('c', 3930, 5408);
  const zebak = roomNpcSeen(11730, 3918, 5404);
  zebak.hp = 500;
  zebak.max = 1000;
  const room = Object.assign(Object.create(Room.prototype), {
    zebak, arterialSpray: true, later(ticks, action) { action(); },
    challengePlayers: () => [player], raid: { area: {}, players: [player], failTask() {} },
  });
  room.bloodBarrage([player]);
  assert.ok(zebak.hp > 500, 'he heals');
  assert.equal(zebak.seen.splats.length, 1, 'and the client is shown it');
  assert.deepEqual(zebak.seen.splats[0][1], { mine: 6, others: 6 }, "live's heal splat id");
  assert.equal(zebak.seen.splats[0][0], zebak.hp - 500, 'the amount that landed on his bar, not the barrage');
  // One hit from full: the splat is what he could take, so the bar and the splat cannot disagree.
  zebak.hp = 995;
  zebak.seen.splats.length = 0;
  room.bloodBarrage([player]);
  assert.equal(zebak.hp, 1000, 'clamped at his maximum');
  assert.equal(zebak.seen.splats[0][0], 5, 'and the heal splat says five');
});

test('a half-worn rock keeps its place until the crumble and the break graphic', () => {
  const { Room, hooks } = roomUnit('../plugins/minigames/toa/Zebak.TombsOfAmascut', 'CRONDIS_BOSS');
  const queue = roomTicks();
  const rock = roomNpcSeen(11740, 3927, 5410);
  rock.hp = 0;
  const room = Object.assign(Object.create(Room.prototype), {
    boulders: [rock], jugs: new Set(), roaring: true, later: queue.later.bind(queue), destroyed: false,
    challengePlayers: () => [], push() {}, isSwimming: () => false, graphic() {}, setObject() {},
    raid: { area: {}, players: [], failTask() {} },
  });
  rock.__toaRock = true;
  rock.__toaRoom = room;
  const before = { npc: rock, preventDeath: false };
  hooks.onNpcBeforeDeath[0](before);
  assert.equal(before.preventDeath, true, 'the engine does not kill it');
  assert.equal(rock.getHitpoints(), 0, "with an empty bar, as live's (fill 0 after the third 50)");
  assert.deepEqual(room.boulders, [rock], 'the rock is still there');
});

test('a tidal wave row slides, faces its travel, and is never bloody at spawn', () => {
  const { Room } = roomUnit('../plugins/minigames/toa/Zebak.TombsOfAmascut', 'CRONDIS_BOSS', clippedCore());
  const spawned = [];
  const room = Object.assign(Object.create(Room.prototype), {
    waves: new Set(), jugs: new Set(), clouds: new Set(), poison: new Map(), activePoison: new Set(), splattered: new Set(),
    raid: { area: {}, players: [], failTask() {} },
    spawn: (id, tile, options) => { const npc = roomNpcSeen(id, tile.x, tile.y); npc.face = options.face; spawned.push(npc); return npc; },
    // The arena's own scenery on shape 22 must not be mistaken for a bleeding player's splatter.
    objectAt: () => ({ getId: () => 45530 }),
    push() {}, isSwimming: () => false, removePoison() {},
  });
  room.spawnWave(true, 4, 2);
  assert.equal(spawned.length, 19, '19 tiles of the 21-tile row');
  assert.ok(spawned.every((wave) => wave.face === 1), 'a row that starts at the south water faces north');
  const wave = spawned[3];
  room.waves = new Set([wave]);
  const tick = () => { room.tickWaves([roomPlayerSeen('c', 3999, 5408)]); };
  tick();
  assert.deepEqual(wave.seen.transforms, [], 'shape 22 scenery alone never bloodies a wave');
  assert.deepEqual(wave.seen.steps, [], 'it is not walked');
  assert.equal(wave.seen.teleports.length, 1, 'it slides one tile instead');
  room.splattered.add(`${wave.getLocation().getX()},${wave.getLocation().getY()}`);
  tick();
  assert.deepEqual(wave.seen.transforms, [11739], 'a bleeding player\'s own splatter does');
});

test('a jug is pushed from a diagonal tile without the player stepping, and glides one tile diagonally', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { World } = require('../dist/game/World');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { ClientConnection } = require('../dist/net/NetworkBuilder');
  const { NPCOptionPacketListener } = require('../dist/net/packet/impl/NPCOptionPacketListener');
  const { PathFinder } = require('../dist/game/model/movement/path/PathFinder');
  const core = PluginManager.getCoreApi();
  CachePipeline.initialize();
  core.RegionManager.init();
  // The room registered on the real plugin api, so the click below goes through its own two hooks:
  // the route that asks for the diagonal reach, and the Push option.
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const registered = new Map();
  const register = Raid.registerRoom;
  Raid.registerRoom = (key, roomClass) => { registered.set(key, roomClass); register(key, roomClass); };
  require('../plugins/minigames/toa/Zebak.TombsOfAmascut')(PluginManager.createApi('ZebakJugPush'));
  Raid.registerRoom = register;
  const Room = registered.get('CRONDIS_BOSS');
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(1301);
  player.setUsername('jugpusher');
  player.setRegistered(true);
  player.setLocation(new core.Location(3930, 5413, 0)); // (-1,+1) of the jug, live's own tile at 1566
  player.needsPlacement = false;
  const jug = core.NPC.create(core.NpcIdentifiers.COL_00FFFF_JUG_COL, new core.Location(3931, 5412, 0));
  jug.__toaJug = { direction: null };
  World.getNpcs().add(jug);
  const rock = core.NPC.create(core.NpcIdentifiers.COL_00FFFF_BOULDER_COL_4, new core.Location(3932, 5411, 0));
  const broken = [];
  const queue = roomTicks();
  const room = Object.assign(Object.create(Room.prototype), {
    boulders: [rock], jugs: new Set([jug]), roaring: false, jugPushes: 0, destroyed: false,
    later: queue.later.bind(queue), breakJug: (npc) => broken.push(npc),
    graphic() {}, setObject() {}, despawn() {}, raid: { area: {}, players: [player], failTask() {} },
  });
  jug.__toaRoom = room;
  t.after(() => {
    player.setRegistered(false);
    World.getNpcs().remove(jug);
  });
  // The defect was the reach, not the push: a diagonal tile is outside the engine's ordinary
  // one-tile entity reach, so the player was walked to a side tile before the push could run.
  assert.equal(PathFinder.reachedEntity(player, jug), false, 'the diagonal tile is not the ordinary reach');
  assert.equal(PathFinder.reachedEntityWithinTile(player, jug), true, 'and it is the reach the room asks the route for');
  new NPCOptionPacketListener().executeOption(player, jug.getIndex(), 1);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3930, 5413], 'the player does not step first');
  assert.equal(player.getMovementQueue().size(), 0, 'and nothing was queued for them');
  assert.deepEqual(jug.__toaJug.direction, [1, -1], 'the push is diagonal');
  room.tickJugs();
  const glide = jug.getExactMove();
  assert.deepEqual([glide.fromX, glide.fromY], [3931, 5412], 'the glide starts on the tile it stood on');
  assert.deepEqual([jug.getLocation().getX(), jug.getLocation().getY()], [3932, 5411], 'and ends one diagonal tile on');
  // Live's own exact_moves pin the convention (north 1024, west 512) and this diagonal reads 1791;
  // the true 45 degrees is 1792, and one unit of 2048 is 0.18 degrees. Either is the same direction.
  assert.ok(Math.abs(glide.angle - 1791) <= 1, 'it faces the way it travels');
  assert.deepEqual(jug.getTickHits().map((hit) => [hit.getDamage(), hit.getSplatType(true)]), [[5, 17]],
    "a rock takes its 5 off it on that tick: live's `hit id=17 value=5`");
  queue.run();
  assert.deepEqual(broken, [jug], 'and then it shatters');
});

test('the seventh acid look appears, so all seven of live\'s are in the room', () => {
  const { Room } = roomUnit('../plugins/minigames/toa/Zebak.TombsOfAmascut', 'CRONDIS_BOSS');
  const looks = new Set();
  const room = Object.assign(Object.create(Room.prototype), {
    poison: new Map(), activePoison: new Set(),
    setObject: (id) => looks.add(id),
    soundAt() {}, areaSound() {},
  });
  for (let i = 0; i < 200; i++) room.addPoison({ x: 3926 + (i % 17), y: 5398 + Math.floor(i / 17) }, false);
  for (let id = 45570; id <= 45576; id++) assert.ok(looks.has(id), `${id} is one of the seven`);
});

test("his hit sound is heard ten tiles away, as live's is", () => {
  const { Room, hooks } = roomUnit('../plugins/minigames/toa/Zebak.TombsOfAmascut', 'CRONDIS_BOSS');
  const player = roomPlayerSeen('c', 3930, 5408);
  const room = Object.assign(Object.create(Room.prototype), {
    destroyed: false, raid: { players: [player], failTask() {}, damageFactor: () => 1 },
    checkPhases() {},
  });
  const zebak = roomNpcSeen(11730, 3918, 5404);
  zebak.__toaZebak = true;
  zebak.__toaRoom = room;
  const hit = { getTotalDamage: () => 12, getCombatMethod: () => ({ type: () => 'melee' }) };
  hooks.onPlayerDealtDamage[0]({ target: zebak, hit, player });
  const sounds = player.sent.filter(([name]) => name === 'sendAreaSound');
  assert.equal(sounds.length, 1);
  assert.equal(sounds[0][1], 6590, 'toa_zebak_defend_01');
  assert.equal(sounds[0].at(-1), 10, 'across ten tiles, not fourteen');
});

test('the jugs and pools are thrown on the special’s own tick and land on the tail-slam tick', () => {
  const { Room, Shared } = roomUnit('../plugins/minigames/toa/Zebak.TombsOfAmascut', 'CRONDIS_BOSS', clippedCore());
  const player = roomPlayerSeen('c', 3930, 5408);
  const queue = roomTicks();
  const events = [];
  const room = Object.assign(Object.create(Room.prototype), {
    boulders: [], jugs: new Set(), busy: false, wavesDone: 0, wavesSouth: true, attackTicks: 0,
    challengePlayers: () => [player], later: queue.later.bind(queue), raid: { area: {}, players: [player], failTask() {} },
    pathLevel: () => 0, graphic() {}, soundAll() {}, shakeCameras() {}, setObject() {},
    spawn: () => null,
    zebak: roomNpcSeen(11730, 3918, 5404), tail: roomNpcSeen(11731, 3909, 5403),
    freeTiles: () => [], addPoison: () => { events.push(['pools', queue.current]); },
    spawnJugs: () => events.push(['jugs', queue.current]),
  });
  room.zebak.performAnimation = (animation) => events.push([animation.getId(), queue.current]);
  const original = Shared.tileProjectile;
  const thrown = [];
  Shared.tileProjectile = () => { thrown.push(queue.current); return 5; };
  try {
    room.waveSpecial();
    queue.run();
  } finally {
    Shared.tileProjectile = original;
  }
  // Rev 243: 9624, the projectiles and 5908 all on 1374, and the landing on the tail call at 1379 (again
  // 1480 and 1485); 223 had the throws a tick after the animation.
  const shoot = events.find(([what]) => what === 9624);
  assert.ok(thrown.length > 0 && shoot, 'the special throws');
  assert.deepEqual([...new Set(thrown)], [shoot[1]], 'every projectile on the animation’s own tick');
  const call = events.find(([what]) => what === 9630);
  const pools = events.find(([what]) => what === 'pools');
  const jugs = events.find(([what]) => what === 'jugs');
  assert.ok(call && pools && jugs, 'the call, the pools and the jugs all happen');
  assert.equal(pools[1], call[1], 'the pools land with the call');
  assert.equal(jugs[1], call[1], 'and so do the jugs');
  assert.equal(call[1] - shoot[1], 5, 'five ticks after the throw');
});

test("the scream's dust covers the island's floor and nothing beyond it", () => {
  const blocked = [[3926, 5398], [3942, 5418], [3930, 5398]];
  const { Room } = roomUnit('../plugins/minigames/toa/Zebak.TombsOfAmascut', 'CRONDIS_BOSS', clippedCore(blocked));
  const drawn = [];
  const room = Object.assign(Object.create(Room.prototype), {
    boulders: [], objectAt: () => null, raid: { area: {}, players: [], failTask() {} },
    graphic: (id, tile) => drawn.push([tile.x, tile.y]),
  });
  room.screamDust();
  // x 3927..3942 less four corners live never dusts, less the one blocked tile left in that box.
  assert.equal(drawn.length, 16 * 21 - 4 - 1, 'the walkable tiles of the box, not all of it');
  for (const [x, y] of blocked) assert.ok(!drawn.some(([dx, dy]) => dx === x && dy === y), `(${x},${y}) is not floor`);
});

test('Zebak is faced at the arena on his add tick, not at a compass point', () => {
  const { Room } = roomUnit('../plugins/minigames/toa/Zebak.TombsOfAmascut', 'CRONDIS_BOSS');
  const room = Object.assign(Object.create(Room.prototype), {
    pathLevel: () => 2,
    spawn: (id, tile, options) => { const npc = roomNpcSeen(id, tile.x, tile.y); npc.face = options.face; return npc; },
    setObject() {}, def: { spawn: { z: 0 } },
    raid: { area: {}, players: [], failTask() {}, settings: { isActive: () => false } },
  });
  room.build();
  assert.deepEqual(room.zebak.seen.faced, [[3932, 5408]], "live's one facing, at the arena");
  assert.deepEqual(room.tail.seen.faced, [[3923, 5407]], 'and one on the tail');
  assert.equal(room.zebak.face, 4, 'the spawn angle stays east');
});

test('the dead form and the completion share a tick, and the bodies stay for the players to leave', () => {
  const { Room } = roomUnit('../plugins/minigames/toa/Zebak.TombsOfAmascut', 'CRONDIS_BOSS');
  const queue = roomTicks();
  const zebak = roomNpcSeen(11730, 3918, 5404);
  const tail = roomNpcSeen(11731, 3909, 5403);
  const events = [];
  const room = Object.assign(Object.create(Room.prototype), {
    zebak, tail, dying: false, npcs: new Set([zebak, tail]), npcsRemoved: [],
    later: queue.later.bind(queue),
    despawn: (npc) => { room.npcs.delete(npc); events.push(['gone', queue.current]); },
    shakeCameras() {}, complete: () => events.push(['complete', queue.current]),
  });
  room.died();
  queue.run();
  assert.ok(events.some(([what]) => what === 'complete'), 'the room completes');
  assert.deepEqual(zebak.seen.transforms, [11733], "live's dead body");
  assert.deepEqual(tail.seen.transforms, [11734], "and its dead tail");
  // Live's `del` for both comes with the player's own exit (1717, three ticks after `opnpc3` at 1714, with
  // the old instance's coordinates; 235/03431 the same), not from a timer six ticks after the completion.
  assert.equal(events.some(([what]) => what === 'gone'), false, 'and nothing removes them on a timer');
  assert.equal(room.npcs.size, 2, 'so a player still in the arena sees them');
});

test("a rolling jug's glide is a whole tile long, with the angle it travels", () => {
  const { Room, core } = roomUnit('../plugins/minigames/toa/Zebak.TombsOfAmascut', 'CRONDIS_BOSS', clippedCore());
  const { Location } = core;
  // The room used to teleport the jug first and glide it after, so both ends of the exact_move were
  // the same tile and the client snapped it there: every one of our own capture's 31 glide ticks had
  // a zero length. Live glides it, from the tile it stood on, with the angle it travels.
  const roll = (direction) => {
    const jug = core.NPC.create(core.NpcIdentifiers.COL_00FFFF_JUG_COL, new Location(3931, 5412, 0));
    jug.__toaJug = { direction, left: 11 };
    const room = Object.assign(Object.create(Room.prototype), {
      boulders: [], jugs: new Set([jug]), later() {}, breakJug() {}, graphic() {}, despawn() {},
      raid: { area: {}, players: [], failTask() {} },
    });
    room.tickJugs();
    return jug;
  };
  const north = roll([0, 1]);
  const glide = north.getExactMove();
  assert.ok(glide, 'the jug glides its tile');
  assert.deepEqual([glide.fromX, glide.fromY], [3931, 5412], 'from the tile it stood on');
  assert.deepEqual([north.getLocation().getX(), north.getLocation().getY()], [3931, 5413], 'to the one it rolls onto');
  assert.deepEqual([glide.startCycles, glide.endCycles], [0, 30], 'over the whole tick');
  assert.equal(glide.angle, 1024, "live's angle rolling north, on 14 of 14 of its glide ticks");
  assert.deepEqual(north.getFaceAngle(), { angle: 1024, instant: true }, 'and the facing goes out with each glide');
  assert.equal(roll([-1, 0]).getExactMove().angle, 512, 'west is 512, not the old 0 for every direction');
});

test('a jug driven into a rock shows its 5 on the collision tick, and breaks the one after', () => {
  const { Room, core } = roomUnit('../plugins/minigames/toa/Zebak.TombsOfAmascut', 'CRONDIS_BOSS', clippedCore());
  const { Location } = core;
  const rock = core.NPC.create(core.NpcIdentifiers.COL_00FFFF_BOULDER_COL_4, new Location(3931, 5413, 0));
  const jug = core.NPC.create(core.NpcIdentifiers.COL_00FFFF_JUG_COL, new Location(3931, 5412, 0));
  jug.__toaJug = { direction: [0, 1], left: 11 };
  const broken = [];
  const queue = roomTicks();
  const room = Object.assign(Object.create(Room.prototype), {
    boulders: [rock], jugs: new Set([jug]), later: queue.later.bind(queue),
    breakJug: (npc) => broken.push(npc), graphic() {}, despawn() {},
    raid: { area: {}, players: [], failTask() {} },
  });
  room.tickJugs();
  // Live shows `hit id=17 value=5` on the jug on the tick it hits the rock and `del`s it the next
  // (1446, 1567). The room's pending damage landed a tick later, when the jug had already gone.
  assert.deepEqual(jug.getTickHits().map((hit) => [hit.getDamage(), hit.getSplatType(true)]), [[5, 17]],
    'the 5, on the collision tick');
  assert.equal(jug.getHitpoints(), 0, "its bar is empty, as live's");
  assert.ok(room.jugs.has(jug), 'it is still in the world for the tick its 5 shows');
  assert.deepEqual(broken, [], 'nothing breaks before it');
  queue.run();
  assert.deepEqual(broken, [jug], 'and then it breaks, as live removes it the tick after');
});

test('the roar is a timer on the special: R+31 for the first, R+26 for the second', () => {
  const { Room } = roomUnit('../plugins/minigames/toa/Zebak.TombsOfAmascut', 'CRONDIS_BOSS');
  const runFor = (roarsDone, attackSpeed) => {
    const queue = roomTicks();
    const events = [];
    const rock = roomNpcSeen(11737, 3927, 5406);
    rock.performAnimation = (animation) => events.push([animation.getId(), queue.current]);
    const room = Object.assign(Object.create(Room.prototype), {
      roarsDone, attackSpeed, busy: false, roaring: false, attackTicks: 0, boulders: [rock],
      later: queue.later.bind(queue), raid: { area: {}, players: [], failTask() {} },
      throwBoulders: () => true, soundAll() {}, graphic() {}, removeBoulder: () => events.push(['cleared', queue.current]),
      screamDust: () => events.push(['dust', queue.current]),
      scream: (first) => events.push([first ? 'wave-1' : 'wave', queue.current]),
      zebak: roomNpcSeen(11730, 3918, 5404), tail: roomNpcSeen(11731, 3909, 5403),
    });
    room.zebak.performAnimation = (animation) => events.push([animation.getId(), queue.current]);
    room.boulderSpecial();
    queue.run();
    return { events, last: queue.current, room };
  };
  const roarAt = (run) => run.events.find(([what]) => what === 9628)[1];
  // Interval 6 is tsps's at path 2-3, live's Expert one: 31 and 26 (19 and 9 samples), against the
  // round-1 constant 33 for both. Interval 7 and 5 are live's own other speeds (33 and 29).
  assert.equal(roarAt(runFor(0, 6)), 31, 'the first roar');
  assert.equal(roarAt(runFor(1, 6)), 26, 'the second, three attacks after it rather than four');
  assert.equal(roarAt(runFor(0, 7)), 33, "19 + 2 x interval, at live's 7-tick interval");
  assert.equal(roarAt(runFor(0, 5)), 29, 'and at 5');
  for (const run of [runFor(0, 6), runFor(1, 6)]) {
    const at = roarAt(run);
    const ticks = (what) => run.events.filter(([name]) => name === what).map(([, tick]) => tick);
    assert.deepEqual(ticks('dust'), [at + 3, at + 5, at + 7], 'the dust follows the roar');
    assert.deepEqual(ticks('wave-1'), [at + 4], 'and the first wave hits a tick after its dust');
    assert.deepEqual(ticks('wave'), [at + 6, at + 8], 'then the other two');
    assert.deepEqual(ticks(7717), [at + 9], 'the rock crumbles nine ticks after the roar');
    assert.deepEqual(ticks('cleared'), [at + 12], 'and goes three later');
    assert.equal(run.last, at + 25, 'the special ends 25 ticks after the roar, not 58 after its start');
    assert.equal(run.room.busy, false);
    assert.equal(run.room.roaring, false);
  }
});

test('the second rock special throws on its own tick and lands all of it at R+5', () => {
  const { Room, Shared } = roomUnit('../plugins/minigames/toa/Zebak.TombsOfAmascut', 'CRONDIS_BOSS', clippedCore());
  const original = Shared.tileProjectile;
  const originalPick = Shared.randomOf;
  const runFor = (roarsDone) => {
    const flights = [3, 4, 5];
    Shared.randomOf = () => flights.shift();
    const queue = roomTicks();
    const events = [];
    const projectiles = [];
    Shared.tileProjectile = (area, from, to, id, options) => {
      projectiles.push({ id, options, tick: queue.current });
      return 5;
    };
    const room = Object.assign(Object.create(Room.prototype), {
      roarsDone, attackSpeed: 6, busy: false, roaring: false, attackTicks: 0, boulders: [], jugs: new Set(),
      objects: new Map(), def: { spawn: { z: 0 } },
      later: queue.later.bind(queue), graphic() {}, setObject() {}, soundAt() {}, removePoison() {},
      removeBoulder: () => {},
      raid: { area: {}, players: [], failTask() {} },
      freeTiles: () => [], challengePlayers: () => [],
      pickBoulders: () => [{ x: 3927, y: 5406 }, { x: 3927, y: 5408 }, { x: 3929, y: 5407 }],
      spawn: (id, tile) => { events.push(['rock', queue.current]); return roomNpcSeen(id, tile.x, tile.y); },
      landPools: () => events.push(['pools', queue.current]),
      spawnJugs: () => events.push(['jugs', queue.current]),
      zebak: roomNpcSeen(11730, 3918, 5404), tail: roomNpcSeen(11731, 3909, 5403),
    });
    room.zebak.performAnimation = () => {};
    room.boulderSpecial();
    queue.run();
    return { projectiles, events };
  };
  try {
    const first = runFor(0);
    const second = runFor(1);
    const rocks = (run) => run.projectiles.filter(({ id }) => id === 2172);
    // Thrown at R+1 the first time and R+0 the second; each rock then flies 90, 120 or 150 cycles of its own.
    assert.deepEqual([...new Set(first.projectiles.map(({ tick }) => tick))], [1], 'the first throws a tick in');
    assert.deepEqual([...new Set(second.projectiles.map(({ tick }) => tick))], [0], 'the second on its own tick');
    for (const run of [first, second]) {
      assert.deepEqual(rocks(run).map(({ options }) => options.duration), [60, 90, 120], '90, 120 and 150 with the 30 delay');
    }
    for (const run of [first, second]) {
      for (const { options } of run.projectiles) {
        assert.equal(options.progress, 100, "live's throw projectiles all start 100/128ths into the tile");
        assert.equal(options.angle, 35);
        assert.equal(options.delay, 30);
      }
    }
    const landed = (run) => run.events.map(([what, tick]) => [what, tick]);
    assert.deepEqual(landed(first), [['rock', 4], ['rock', 5], ['rock', 6], ['pools', 6], ['jugs', 6]],
      'each rock as its flight ends, the jugs and pools five ticks after the throw');
    assert.deepEqual(landed(second), [['rock', 3], ['rock', 4], ['rock', 5], ['pools', 5], ['jugs', 5]]);
  } finally {
    Shared.tileProjectile = original;
    Shared.randomOf = originalPick;
  }
});

test("Zebak's overhead bar is live's 20, on the body and on the form he enrages into", () => {
  const { Room, Shared } = roomUnit('../plugins/minigames/toa/Zebak.TombsOfAmascut', 'CRONDIS_BOSS');
  const room = Object.assign(Object.create(Room.prototype), {
    pathLevel: () => 2, def: { spawn: { z: 0 } }, setObject() {}, challengePlayers: () => [],
    spawn: (id, tile, options) => { const npc = roomNpcSeen(id, tile.x, tile.y); npc.face = options.face; return npc; },
    raid: { area: {}, players: [], failTask() {}, settings: { isActive: () => false } },
  });
  room.build();
  // Live's headbar is id 20 on all 274 sends; ours went out as id 0 on all 69.
  assert.deepEqual(room.zebak.seen.bars, [Shared.HEALTH_BAR.ZEBAK], 'bar 20 at 120 wide, on his add');
  assert.equal(Shared.HEALTH_BAR.ZEBAK.id, 20);
  const zebak = room.zebak;
  zebak.getCurrentDefinition = () => ({ getStats: () => [0, 0, 99] });
  zebak.getDefenceLevel = () => 99;
  zebak.setDefenceLevel = () => {};
  zebak.setHitpoints(20);
  room.lastPhase = false; room.specialsDone = 4; room.queued = []; room.attackSpeed = 6; room.soundAll = () => {};
  room.checkPhases();
  assert.deepEqual(zebak.seen.transforms, [11732], 'he enrages into 11732');
  assert.deepEqual(zebak.seen.bars, [Shared.HEALTH_BAR.ZEBAK], 'the same NPC transformed, so the one bar covers both');
});

test("Zebak's track takes over from the challenge start, over the ambience; Crondis keeps it", () => {
  const { Room } = roomUnit('../plugins/minigames/toa/Zebak.TombsOfAmascut', 'CRONDIS_BOSS');
  const room = Object.assign(Object.create(Room.prototype), { stage: 'idle' });
  // The arena's own map music area is already toa_boss_zebak, so a null answer here would leave his track
  // playing from the moment the player walks in (tsps 2201 for a 2206 start). Live is on toa_ambience
  // until the challenge, which is why the room names it: live starts Zebak at 1309 and the boss track
  // comes at 1311, the music manager's one-tick delay.
  assert.equal(room.getMusicTrack({}), 730, 'toa_ambience before the challenge');
  room.stage = 'started';
  assert.equal(room.getMusicTrack({}), 736, 'toa_boss_zebak from the start');
  room.stage = 'completed';
  assert.equal(room.getMusicTrack({}), 730, 'and the ambience again once the fight is over');
  const { Room: Puzzle } = roomUnit('../plugins/minigames/toa/Crondis.TombsOfAmascut', 'CRONDIS_PUZZLE');
  const puzzle = Object.create(Puzzle.prototype);
  assert.equal(puzzle.getMusicTrack({}), 730, 'toa_ambience before the puzzle, as live');
  puzzle.stage = 'started';
  assert.equal(puzzle.getMusicTrack({}), 733, 'toa_path_crondis while it is on');
  puzzle.stage = 'completed';
  assert.equal(puzzle.getMusicTrack({}), 730, 'and the ambience once it is beaten');
});

test('the palm pays no room points for its water, only the puzzle completion', () => {
  const { Room, core } = roomUnit('../plugins/minigames/toa/Crondis.TombsOfAmascut', 'CRONDIS_PUZZLE');
  const player = roomPlayerSeen('c', 3933, 5280);
  player.getInventory = () => ({ contains: () => true });
  const points = [];
  const room = Object.assign(Object.create(Room.prototype), {
    water: new Map([[player, 300]]), goal: 400, watered: 0, isStarted: () => true,
    palm: roomNpcSeen(core.NpcIdentifiers.COL_00FFFF_PALM_OF_RESOURCEFULNESS_COL, 3933, 5279), updatePalm() {},
    raid: { area: {}, players: [player], failTask() {}, addPoints: (...args) => points.push(args) },
  });
  room.waterPalm(player);
  // Live's Crondis room counter stays at 0 through the puzzle, and a user's run whose total only
  // fits with no MVP there: paying for the water also made the waterer the room's most valuable
  // player, worth 300 a player on top. The puzzle's own 400 completion points are the raid's.
  assert.deepEqual(points, [], 'no room points for watering the palm');
  assert.equal(room.watered, 300, 'the water still fills it');
  assert.equal(room.waterOf(player), 0, 'and the container is emptied into it');
});
})();
(() => {

// --------------------------------------------------------------- Path of Het and Akkha

/** A tile with the Location semantics a room's helpers use (transform, equals, distance). */
const toaPoint = (x, y, z = 0) => new (require('../dist/game/model/Location').Location)(x, y, z);

/** The raid a room reaches through: its members, its area and the points and tasks it writes. */
function toaRaidStub(players, roomKey) {
  const raid = {
    players, original: new Set(players), pathLevels: [0, 0, 0, 0], results: [], settings: { isActive: () => false, mode: 'Normal' },
    area: { add() {}, detach() {}, enter() {}, postEnter() {}, postLeave() {} },
    member: () => ({ points: 0, roomPoints: 0, roomScores: [], tallies: {}, damageDone: 0, ghost: false, roomKey }),
    roomFor: () => raid.room, addPoints() {}, tally() {}, revive() {}, failTask() {}, completeTask() {},
    scale() {}, pathLevel: () => 0, damageFactor: () => 1, startChallengeState() {}, completeRoomPoints() {},
    sendCompletionMessages() {}, completePath() {}, completeTaskFor() {},
  };
  return raid;
}

/** A stand-in NPC: the room tells it what to do and the test reads it back. */
function toaFakeNpc({ id = 0, x = 3673, y = 5407, z = 1, hitpoints = 1000 } = {}) {
  const npc = {
    id, hitpoints, max: hitpoints, graphics: [], animations: [], healthBar: null, tints: [], transforms: [], jumps: [],
    getLocation: () => toaPoint(x, y, z),
    getId: () => id,
    getHitpoints: () => npc.hitpoints,
    setHitpoints: (value) => { npc.hitpoints = value; return npc; },
    getMaxHitpoints: () => npc.max,
    setMaxHitpoints: (value) => { npc.max = value; return npc; },
    setHealthBar: (bar) => { npc.healthBar = bar; },
    flags: [], moves: [],
    setFlag: (name) => npc.flags.push(name),
    hasFlag: (name) => npc.flags.includes(name),
    getCurrentDefinition: () => ({}),
    pet: false,
    setUntargetable() {}, setVisible() {}, setEnabledOps: (mask) => { npc.enabledOps = mask; },
    teleportInView: (location) => { npc.moves.push([location.getX(), location.getY()]); },
    setNpcTransformationId: (form) => npc.transforms.push(form),
    performAnimation: (animation) => npc.animations.push(animation?.getId?.() ?? animation),
    performGraphic: (graphic) => npc.graphics.push(graphic),
    tint: (tint) => npc.tints.push(tint),
    telejump: (location) => npc.jumps.push(location),
    moveTo() {},
    holdFaceTile() {}, removeHeadbar() {}, showHitsplat() {},
    getMovementCoordinator: () => ({ setRadius() {} }),
    getMovementQueue: () => ({ setBlockMovement() {}, reset() {}, size: () => 0 }),
    getCombat: () => ({ reset() {}, attack() {}, getTarget: () => null, setAttackDelay: (ticks) => npc.attackDelays.push(ticks), getAttackDelay: () => 0, getHitQueue: () => ({ addPendingDamage() {} }) }),
    attackDelays: [],
    isRegistered: () => true,
  };
  return npc;
}

/** A Het room with its scheduling, graphics and spawns recorded; `runLater` runs what it queued. */
function hetFixture(t, options = {}) {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Het = require('../plugins/minigames/toa/Het.TombsOfAmascut');
  CachePipeline.initialize();
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
  const player = options.player ?? raidPlayer('het');
  Object.assign(player, { performAnimation() {}, getLocation: () => toaPoint(3680, 5280, 0) });
  const raid = toaRaidStub([player], 'HET_PUZZLE');
  const room = new Het._test.HetPuzzleRoom(raid, Shared.ROOMS.HET_PUZZLE);
  raid.room = room;
  room.orbs = new Set();
  room.layout = new Map();
  room.miners = new Set();
  room.lastStep = new Map();
  room.previousTile = new Map();
  const queue = [];
  const graphics = [];
  const despawned = [];
  room.roomPlayers = () => [player];
  room.challengePlayers = (filter) => [player].filter(filter ?? (() => true));
  room.later = (ticks, action) => queue.push({ ticks, action });
  room.repeat = (ticks, action) => queue.push({ ticks, action, repeat: true });
  room.graphic = (id, tile, graphicOptions = {}) => graphics.push({ id, x: tile.x, y: tile.y, ...graphicOptions });
  room.despawn = (npc) => despawned.push(npc);
  const runLater = () => {
    const pending = queue.splice(0);
    for (const entry of pending) entry.action();
    return pending.map((entry) => entry.ticks);
  };
  return { room, raid, player, State, Shared, Het, queue, graphics, despawned, runLater };
}

/** A stand-in orb of darkness rolling in `direction` from (x, y). */
const hetOrb = (x, y, direction, born = -1) => ({ __toaOrb: direction, __toaBorn: born, getLocation: () => toaPoint(x, y) });

test('the strike clears every orb of darkness, each bursting a tile along its direction', (t) => {
  const { room, player, graphics, despawned } = hetFixture(t);
  const east = hetOrb(3670, 5280, 'EAST');
  const west = hetOrb(3689, 5280, 'WEST');
  room.orbs = new Set([east, west]);
  room.seal = toaFakeNpc({ id: 11706, x: 3679, y: 5279, z: 0 });
  room.shakeCameras = () => {};
  room.takeMirrors = () => {};
  room.weaken();
  assert.equal(room.orbs.size, 0, 'live deletes 175 of 175 orbs on the strike tick, none walk on');
  assert.deepEqual(despawned, [east, west], 'both are gone');
  // Live: 110 of the 175 strike bursts sit one tile along the orb's direction, 24 on its own tile.
  assert.deepEqual(graphics.filter((graphic) => graphic.id === 379).map(({ x, y }) => [x, y]),
    [[3671, 5280], [3688, 5280]], '379 one tile along each orb, not on the orb itself');
  const bursts = player.sent.filter(([key, id]) => key === 'sendAreaSound' && id === 179);
  assert.equal(bursts.length, 1, 'the burst sound is not per orb (47 of 175 on live), so it goes out once');
});

test('an orb of darkness is born on the warned tile and takes its first step a tick later', (t) => {
  const { room, Shared } = hetFixture(t);
  let now = 1000;
  t.mock.method(Shared, 'cycle', () => now);
  t.mock.method(Shared, 'floorFree', () => true);
  const walked = [];
  t.mock.method(Shared, 'walkStraight', (npc, tile) => walked.push([tile.getX(), tile.getY()]));
  room.orbs = new Set([hetOrb(3670, 5280, 'EAST', 1000)]);
  room.moveOrbs();
  // Live: 1886 of 1886 adds sit on the warned tile and 1768 first steps are at add+1.
  assert.deepEqual(walked, [], 'the orb it just added has not taken a step yet');
  now = 1001;
  room.moveOrbs();
  assert.deepEqual(walked, [[3671, 5280]], 'it takes its own first step a tick later');
  walked.length = 0;
  room.orbs = new Set([hetOrb(3688, 5280, 'WEST', 900)]);
  room.moveOrbs();
  assert.deepEqual(walked, [[3687, 5280]], 'an orb from an earlier tick rolls on this one');
});

test('the strike and the completion shake the camera, and it comes back afterwards', (t) => {
  const { room, player, runLater } = hetFixture(t);
  room.seal = toaFakeNpc({ id: 11706, x: 3679, y: 5279, z: 0 });
  room.takeMirrors = () => {};
  player.sent.length = 0;
  room.weaken();
  assert.deepEqual(player.sent.filter(([key]) => key === 'sendCameraShake'), [['sendCameraShake', 2, 2, 10, 10]],
    'axis 2, random 2, sine 10 at rate 10 on the strike');
  assert.deepEqual(runLater(), [3], 'reset 3 ticks later');
  assert.deepEqual(player.sent.filter(([key]) => key === 'sendCameraReset').length, 1);
  // The completion's own shake, without walking the room's cleanup.
  room.clearLayout = () => {};
  room.takeMirrors = () => {};
  room.setObject = () => {};
  room.despawn = () => {};
  room.miners = new Set();
  room.raid.completeTask = () => {};
  player.sent.length = 0;
  room.onComplete();
  assert.deepEqual(player.sent.filter(([key]) => key === 'sendCameraShake'), [['sendCameraShake', 0, 5, 15, 10]],
    'axis 0, random 5, sine 15 on the completion');
  assert.deepEqual(runLater(), [2], 'and back 2 ticks later');
});

test('the seal swing starts on click+1, swings fully on click+3 and is hit a tick after, and the room closes a tick after the last hit', (t) => {
  const { room, player, State, queue, runLater } = hetFixture(t);
  const { ItemIdentifiers: Items } = require('../dist/util/ItemIdentifiers');
  Object.assign(player, {
    getSkillManager: () => ({ getMaxLevel: () => 99, getCombatLevel: () => 126, getCurrentLevel: () => 99, addExperiences() {} }),
    getEquipment: () => ({ getItems: () => [] }),
    getInventory: () => ({ contains: (id) => id === Items.RUNE_PICKAXE, getItems: () => [{ getId: () => Items.RUNE_PICKAXE, getAmount: () => 1 }], getValidItems: () => [], getFreeSlots: () => 1, adds() {}, delete() {} }),
    getMovementQueue: () => ({ size: () => 0 }),
  });
  room.stage = State.STAGE.STARTED;
  room.weakenedTicks = 10;
  room.sealHealth = 1;
  room.seal = toaFakeNpc({ id: 11706, x: 3679, y: 5279, z: 0 });
  room.complete = () => { room.completed = true; };
  const animations = [];
  player.performAnimation = (animation) => animations.push(animation);
  room.destroySeal(player);
  // Live (1778 click): the message and the opening 9481 at 1779, then 9481 + `mine_ore` at 1781 and the 19 at
  // 1782 - the hit is the tick after the swing - and again 1784 -> 1785, every three.
  assert.deepEqual(queue.map((entry) => entry.ticks).slice(0, 2), [1, 3],
    'the swing message a tick after the click, the first full swing 3 after the click');
  assert.deepEqual(player.messages, [], 'nothing on the click tick itself');
  assert.equal(animations.length, 0, 'and no animation on the click tick: live sends 9481 with the message');
  const mined = () => player.sent.filter(([key, id]) => key === 'sendSound' && id === 3600).length;
  assert.deepEqual(runLater(), [1, 3], 'the message with its animation, then the first swing');
  assert.ok(player.sent.some(([key, , text]) => key === 'sendTypedMessage' && text === 'You swing your pick at the seal.'),
    'the message lands with the +1, on the filtered channel');
  assert.equal(animations.length, 2, 'the opening animation with the message and the swing animation');
  assert.equal(mined(), 1, 'the swing plays mine_ore on its own tick');
  assert.equal(room.sealHealth, 1, 'but the hit is not on the swing tick');
  assert.equal(queue[0].ticks, 1, 'it is a tick after it');
  runLater();
  assert.equal(room.sealHealth, 0, 'the swing lands on the seal a tick after the swing (live 1781 -> 1782)');
  assert.equal(queue[0].ticks, 1, 'the room completes 1 tick after the last hit (live 1800 -> 1801)');
  runLater();
  assert.equal(room.completed, true);
});

test('the rockfall draws six tiles from live’s ring, not from four small boxes', (t) => {
  const { room, player, graphics } = hetFixture(t);
  for (let strike = 0; strike < 400; strike++) room.dropRocks();
  assert.equal(graphics.length, 400 * 6, 'six graphics a strike');
  assert.ok(graphics.every((graphic) => graphic.id === 60 && graphic.delay === 15), 'rockfall (60) at delay 15');
  const inRing = ({ x, y }) => x >= 3674 && x <= 3686 && y >= 5274 && y <= 5286
    && !(x >= 3676 && x <= 3685 && y >= 5279 && y <= 5282);
  assert.ok(graphics.every(inRing), 'every tile falls inside live’s ring and outside the statues’ block');
  const seen = new Set(graphics.map(({ x, y }) => `${x},${y}`));
  // Half of live's 528 rockfall tiles fell outside the four boxes the room used.
  for (const tile of ['3678,5283', '3682,5274', '3685,5275', '3674,5279', '3686,5286']) {
    assert.ok(seen.has(tile), `(${tile}) is a tile live drops rocks on`);
  }
  assert.equal(player.sent.filter(([key, id]) => key === 'sendAreaSound' && id === 6542).length, 400,
    'the rockfall sound is an area sound at the room centre');
});

test('the room’s sounds are positioned, and the beam ends with windbolt_hit', (t) => {
  const { room, player, Shared } = hetFixture(t);
  room.layout = new Map();
  room.blockerAt = (x, y) => (x === 3670 && y === 5280 ? { id: 45459, rotation: 0 } : null);
  room.beamGraphic = () => {};
  room.challengePlayers = () => [];
  player.sent.length = 0;
  room.fireBeam();
  const sounds = player.sent.filter(([key]) => key === 'sendAreaSound');
  assert.deepEqual(sounds[0], ['sendAreaSound', 6540, 3676, 5280, 0, 1, 0, 30],
    'the beam is at the caster tile with range 30, not a positionless synth');
  const ends = sounds.filter(([, id]) => id === 6546);
  assert.deepEqual(ends, [['sendAreaSound', 6546, 3670, 5280, 0, 1, 0, 5]], 'the impact at range 5');
  const wall = sounds.filter(([, id]) => id === 219);
  assert.deepEqual(wall, [['sendAreaSound', 219, 3670, 5280, 0, 6, 5, 6]],
    'windbolt_hit (219), six loops, range 6, on the impact graphic’s delay');
  assert.equal(player.sent.filter(([key]) => key === 'sendSound').length, 0, 'the room sends no synth sound of its own');
});

test('a full inventory picking a mirror up says what live says, and the mirror stays', (t) => {
  const { room, player } = hetFixture(t);
  const tile = toaPoint(3675, 5271, 0);
  room.layout = new Map([['3675,5271', { id: 45455, shape: 11, rotation: 1, x: 3675, y: 5271 }]]);
  player.getInventory = () => ({ getFreeSlots: () => 0, adds() {}, getItems: () => [], getSlotForItemId: () => -1 });
  room.useMirror(player, { getLocation: () => tile }, 'Pick-up');
  assert.deepEqual(player.messages, ['You need more space to take this.'],
    'live, 2 of 2: 227/01762 and 227/01852');
  assert.ok(room.layout.has('3675,5271'), 'and the mirror is still on the floor');
});

test('the seal carries live’s headbar, type 10 at its definition’s width', (t) => {
  const { room } = hetFixture(t);
  const seal = toaFakeNpc({ id: 11706, x: 3679, y: 5279, z: 0 });
  room.spawn = () => seal;
  room.setObject = () => {};
  room.build();
  assert.deepEqual(seal.healthBar, { id: 10, width: 100 },
    'type 10 in 20 of 20 live rooms: full while protected, then a block per pickaxe hit');
});

/** An Akkha room, built off the real class with its spawns, scheduling and graphics recorded. */
function akkhaFixture(t) {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Akkha = require('../plugins/minigames/toa/Akkha.TombsOfAmascut');
  CachePipeline.initialize();
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
  const player = raidPlayer('akkha', { roomKey: 'HET_BOSS' });
  Object.assign(player, {
    tint() {},
    getPrayerActive: () => [],
    getLocation: () => toaPoint(3673, 5407, 1),
  });
  const raid = toaRaidStub([player], 'HET_BOSS');
  const room = new Akkha._test.AkkhaRoom(raid, Shared.ROOMS.HET_BOSS);
  raid.room = room;
  const queue = [];
  const graphics = [];
  const spawned = [];
  room.spawn = (id, tileValue) => {
    const npc = toaFakeNpc({ id, x: tileValue.x, y: tileValue.y, z: tileValue.z ?? 1, hitpoints: 1000 });
    spawned.push(npc);
    return npc;
  };
  room.despawn = () => {};
  room.setObject = () => {};
  room.setHourglass = () => {};
  room.later = (ticks, action) => queue.push({ ticks, action });
  room.repeat = (ticks, action) => queue.push({ ticks, action });
  room.graphic = (id) => graphics.push(id);
  room.roomPlayers = () => [player];
  room.challengePlayers = (filter) => [player].filter(filter ?? (() => true));
  const runLater = () => {
    const pending = queue.splice(0);
    for (const entry of pending) entry.action();
    return pending.map((entry) => entry.ticks);
  };
  room.build();
  room.akkha.__toaRoom = room;
  return { room, raid, player, State, Shared, Akkha, queue, graphics, spawned, runLater };
}

/** A damage part of a hit, as the engine hands one to a hit-modify handler. */
function hitPart(damage) {
  const part = { damage, getDamage: () => part.damage, setDamage: (value) => { part.damage = value; } };
  return part;
}

function damageHit(...damages) {
  const hit = {
    parts: damages.map(hitPart),
    getHits() { return hit.parts; },
    updateTotalDamage() { hit.updated = true; },
  };
  return hit;
}

test('the hit that crosses a health threshold stops on the floor, as live’s does', (t) => {
  const { room } = akkhaFixture(t);
  room.akkha.hitpoints = 850;
  room.akkha.max = 1000;
  // 80/60/40/20% of 1,000: live reaches 218/436/654/872 of 1,090 exactly, never past.
  const crossing = damageHit(93);
  room.clampToFloor(crossing);
  assert.deepEqual(crossing.parts.map((part) => part.getDamage()), [50], 'the excess is discarded, 850 -> 800');
  assert.equal(crossing.updated, true, 'the total is updated for the splat');
  const under = damageHit(30);
  room.clampToFloor(under);
  assert.deepEqual(under.parts.map((part) => part.getDamage()), [30], 'a hit that stays above the floor is untouched');
  room.akkha.hitpoints = 500;
  const big = damageHit(150);
  room.clampToFloor(big);
  assert.deepEqual(big.parts.map((part) => part.getDamage()), [100], 'the next floor down is 400');
  room.akkha.hitpoints = 850;
  const spread = damageHit(60, 60);
  room.clampToFloor(spread);
  assert.deepEqual(spread.parts.map((part) => part.getDamage()), [0, 50], 'the clamp is spread over the hit’s parts');
  const below = damageHit(20);
  room.akkha.hitpoints = 200;
  room.clampToFloor(below);
  assert.deepEqual(below.parts.map((part) => part.getDamage()), [20], 'under the last threshold nothing is clamped');
});

test('his bar reads 0 at the final stand and after the killing blow, which close the room at +3', (t) => {
  const { room, runLater } = akkhaFixture(t);
  const Downed = require('../plugins/minigames/toa/Akkha.TombsOfAmascut')._test.akkhaDowned;
  room.complete = () => { room.completed = true; };
  room.finalStand();
  assert.equal(room.akkha.hitpoints, 0, 'live’s bar reads 0 on the killing hit (2231), not 1');
  assert.equal(room.standing, true);
  assert.equal(room.falling, false, 'the transition flag is cleared again');
  // The 0 hitpoints must not re-enter the fall: that would jump straight to the death.
  room.falling = true;
  Downed({ npc: room.akkha, preventDeath: false });
  assert.equal(room.dying, false, 'writing 0 hitpoints does not start the death');
  room.falling = false;
  // Nor is a hit on the 0 a killing blow before the restore: he is untargetable for those two ticks.
  Downed({ npc: room.akkha, preventDeath: false });
  assert.equal(room.dying, false,
    'a hit while the bar reads 0 does not close the room early (a defensive invariant: nothing can land there, '
    + 'the engine drops a hit on a target at 0 hitpoints or one that is untargetable)');
  assert.deepEqual(room.akkha.animations, [], 'the transition itself is not on the hit tick');
  assert.deepEqual(runLater(), [1], 'it comes a tick after the hit that took him to 0 (live 2231 -> 2232)');
  assert.deepEqual(room.akkha.animations, [9779], 'with 9779');
  runLater();
  assert.equal(room.akkha.hitpoints, 200, 'and the 20% restore lands two ticks after the transition (live 2234)');
  assert.equal(room.standReady, true, 'from then a hit is the killing blow');
  room.akkha.hitpoints = 0;
  room.akkha.animations.length = 0;
  room.finalDeath();
  assert.deepEqual(room.akkha.animations, [], 'nothing on the killing tick');
  assert.equal(room.akkha.hitpoints, 0, 'the killing blow leaves the bar at 0 (live 2275)');
  assert.deepEqual(runLater(), [1, 3], 'the death animation at +1, the room over at +3');
  assert.deepEqual(room.akkha.animations, [9792], 'npc_akkha_death_spear on him');
  assert.equal(room.akkha.enabledOps, 0, 'his Attack option is cleared with it');
  assert.equal(room.completed, true);
});

test('he attacks a full cycle after reappearing from the memory blast', (t) => {
  const { room } = akkhaFixture(t);
  room.memoryBlast();
  const reappear = room.memory[room.memory.length - 1];
  assert.equal(reappear[0], 0, 'the reappear step is the last of the memory');
  reappear[1]();
  assert.deepEqual(room.akkha.attackDelays, [6],
    'live reappears at 2102 and attacks at 2108, one full cycle; tsps attacked 1-2 ticks later');
});

test('his hit reaction is the room’s own area sound at his feet, not a synth from the combat table', (t) => {
  const { room, player } = akkhaFixture(t);
  const sounds = require('../data/definitions/npc-combat-sounds.json').npcs;
  for (const id of ['11789', '11790', '11791', '11795', '11797', '11798']) {
    assert.equal(sounds[id], undefined, `${id} has no synth hit sound of its own`);
  }
  assert.deepEqual(sounds['16309'], { hit: [[5688, 0]] }, 'the other NPC that makes 5688 keeps it');
  player.sent.length = 0;
  room.hitReaction(room.akkha);
  assert.deepEqual(player.sent.filter(([key]) => key === 'sendAreaSound'),
    [['sendAreaSound', 5688, 3673, 5407, 1, 1, 0, 10]],
    'toa_akkha_defend_01, an area sound of range 10 at the NPC (117 in one live room)');
});

test('the trailing orbs materialise behind you, and around you only with Feeling Special', (t) => {
  const { room, player } = akkhaFixture(t);
  const line = (feelingSpecial) => {
    room.feelingSpecial = feelingSpecial;
    room.trailTicks = 21;
    player.messages.length = 0;
    room.tickTimers();
    return player.messages;
  };
  assert.deepEqual(line(false), ['@mes_hl_pur@Magical orbs begin to materialise behind you!</col>'],
    '223/00014 (main game), four of four');
  assert.deepEqual(line(true), ['@mes_hl_pur@Magical orbs begin to materialise around you!</col>'],
    '227/00553 from 10195, 243/930108 at 2046 and 2140: both with blasts 2 ticks apart');
});

test('his detonation goes off sooner every second path level, and the white tint ends with it', (t) => {
  // 8 ticks at levels 0 and 1, 6 at 3, 4 at 4 and 5 in 40 of 40 (227/00581, 01753, 01759, 01838, 01844, 01845, 01852);
  // 245, 185 and 125 cycles in the 38 of them without Double Trouble. Levels 2 and 6 are the Wiki's "every two path
  // levels" and "capping at four".
  const expected = [[8, 245], [8, 245], [6, 185], [6, 185], [4, 125], [4, 125], [4, 125]];
  for (const [level, [fuse, cycles]] of expected.entries()) {
    const { room, raid, player, graphics, Shared } = akkhaFixture(t);
    raid.pathLevels = [level, level, level, level];
    room.build();
    const raiders = [player, ...['second', 'third'].map((name) =>
      Object.assign(raidPlayer(name, { roomKey: 'HET_BOSS' }), { getPrayerActive: () => [], getLocation: player.getLocation }))];
    for (const raider of raiders) {
      raider.messages.length = 0;
      raider.tints = [];
      raider.tint = (tint) => raider.tints.push(tint);
    }
    room.challengePlayers = (filter) => raiders.filter(filter ?? (() => true));
    const special = t.mock.method(Shared, 'randomOf', (specials) => specials.find((kinds) => kinds.includes('DETONATION')));
    room.runSpecial();
    special.mock.restore();
    assert.deepEqual(room.akkha.animations, [9776], `level ${level}: his special is the detonation`);
    const at = { mark: 0, blast: 0 };
    for (let tick = 1; tick <= 12; tick++) {
      room.tickTimers();
      if (!at.mark && raiders[0].messages.length > 0) at.mark = tick;
      if (!at.blast && graphics.length > 0) at.blast = tick;
    }
    assert.equal(at.mark, 2, `level ${level}: the mark is 2 ticks after the animation`);
    assert.equal(at.blast - at.mark, fuse, `level ${level}: the blast is ${fuse} ticks after the mark`);
    for (const raider of raiders) {
      assert.deepEqual(raider.messages, ['@mes_hl_pur@You have been marked for detonation!</col>']);
      assert.deepEqual(raider.tints, [{ startCycle: 0, endCycle: cycles, hue: 8, saturation: 1, lightness: 100, weight: 112 }],
        `level ${level}: white for ${cycles} cycles`);
    }
  }
});

test('the shadows line goes out alone: the immune line answers an attack', (t) => {
  const { room, player } = akkhaFixture(t);
  player.messages.length = 0;
  room.spawnShadows(true);
  assert.deepEqual(player.messages, ['@mes_hl_mag@Shadows appear throughout the room!</col>'],
    'live 234/00014 tick 2312; its immune line comes with the next swing, at 2316');
  player.messages.length = 0;
  room.immune = false;
  room.isImmune = () => true;
  room.tickImmunity();
  assert.deepEqual(player.messages, [], 'nor does the tick loop send it');
});

const ALIGHT = { HIT: 'You have been set alight!', CAUGHT: 'Someone has set you alight!', GAVE: 'You have set someone alight!', OUT: 'The fire around you goes out.' };

/** An Akkha room with raiders at `places` ([x, y]) and a clock: `step` runs one tick of what the room has put off. */
function akkhaFire(t, places, { raidLevel = 0, pathLevel = 0 } = {}) {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { room, raid, player, State } = akkhaFixture(t);
  const core = PluginManager.getCoreApi();
  let now = 0;
  const due = [];
  const raiders = places.map((place, index) => {
    const raider = index === 0 ? player : raidPlayer(`raider ${index}`, { roomKey: 'HET_BOSS' });
    Object.assign(raider, {
      place, says: [], flames: [], burns: [], lines: [],
      getLocation: () => toaPoint(...raider.place, 1),
      forceChat: (text) => raider.says.push([now, text]),
      performGraphic: (graphic) => raider.flames.push([now, graphic.getId()]),
      getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: ([hit]) => raider.burns.push([now, hit.getDamage()]) }) }),
      getPacketSender: () => ({ sendSound() {}, sendTypedMessage: (type, text) => raider.lines.push([now, type, text]) }),
    });
    return raider;
  });
  raid.settings.raidLevel = raidLevel;
  raid.damageFactor = State.Raid.prototype.damageFactor;
  room.pathLevel = () => pathLevel;
  room.stage = State.STAGE.STARTED;
  room.challengePlayers = (filter) => raiders.filter(filter ?? (() => true));
  room.later = (ticks, action) => due.push({ at: now + ticks, action });
  const step = (ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      now++;
      for (const entry of due.filter(({ at }) => at <= now)) {
        due.splice(due.indexOf(entry), 1);
        entry.action();
      }
    }
  };
  const said = (raider, text) => raider.lines.filter(([, , line]) => line.includes(text)).map(([at]) => at);
  const flames = (raider) => raider.flames.map(([at]) => at);
  return { room, core, raiders, step, said, flames, due, now: () => now };
}

/** Beside Akkha's fire quadrant's first raider, and out of reach. */
const BESIDE = [3674, 5411];
const AWAY = [3678, 5410];

test('fire caught from somebody comes on their flame and goes on from it', (t) => {
  // From flame 1: 227/01845 1793 and 01838 1060; 2: 01852 31318; 4: 01852 31324 and 00581 5142; 5: 00581 5147. 3 follows them.
  for (const [flame, own] of [[1, [2, 5, 8, 11, 14]], [2, [6, 9, 12, 15]], [3, [9, 12, 15]], [4, [12, 15]], [5, [15]]]) {
    const { room, core, raiders: [first, second, away], step, said, flames } = akkhaFire(t, [[3673, 5410], AWAY, AWAY]);
    const caught = 3 * flame - 2;
    away.place = [3671, 5410]; // two tiles off: 13 such raiders in the recordings, none caught it
    room.applyEffect(first, 3);
    step(caught - 1);
    assert.deepEqual(second.lines, [], `flame ${flame}: not before it`);
    second.place = BESIDE;
    step(30);
    assert.deepEqual(flames(first), [1, 4, 7, 10, 13], 'five flames after a hit');
    assert.deepEqual([said(first, ALIGHT.HIT), said(first, ALIGHT.OUT)], [[0], [15]]);
    assert.deepEqual(said(first, ALIGHT.GAVE), [1, 4, 7, 10, 13].slice(flame - 1), `flame ${flame}: told at each with somebody burning beside them`);
    assert.deepEqual(flames(second), own, `caught from flame ${flame}`);
    assert.deepEqual([said(second, ALIGHT.CAUGHT), said(second, ALIGHT.HIT), second.says], [[caught], [], [[caught, 'Argh! It burns!']]]);
    assert.deepEqual(said(second, ALIGHT.OUT), [own.at(-1) + 2]);
    assert.deepEqual(second.burns.map(([at]) => at), own.map((at) => at + 1), 'each burn a tick after its flame');
    assert.deepEqual([away.lines, away.says], [[], []], 'nobody else is told');
    assert.deepEqual([...new Set([...first.lines, ...second.lines].map(([, type]) => type))], [core.ChatType.SPAM], 'all on the filtered channel: 47 of 47 in rev 227');
    assert.deepEqual(second.lines[0], [caught, core.ChatType.SPAM, `@mes_hl_red@${ALIGHT.CAUGHT}</col>`]);
  }
});

test('another hit by fire starts it over', (t) => {
  // 227/01762: hit at 19874, 19877 and 19878, with flames at 19875, 19879, 19882, 19885, 19888 and 19891, and out at 19893.
  const { room, raiders: [raider], step, said, flames } = akkhaFire(t, [[3673, 5410]]);
  for (const at of [3, 4]) room.later(at, () => room.applyEffect(raider, 3));
  room.applyEffect(raider, 3);
  step(34);
  assert.deepEqual([said(raider, ALIGHT.HIT), flames(raider), said(raider, ALIGHT.OUT)], [[0, 3, 4], [1, 5, 8, 11, 14, 17], [19]]);
  // 227/01753 4953: twice on one tick, two lines and one fire.
  raider.lines.length = raider.flames.length = 0;
  room.applyEffect(raider, 3);
  room.applyEffect(raider, 3);
  step(30);
  assert.deepEqual([said(raider, ALIGHT.HIT).length, flames(raider).length, said(raider, ALIGHT.OUT).length], [2, 5, 1]);
});

test('whoever is out can catch the next fire, but never the same one again', (t) => {
  for (const together of [true, false]) {
    const { room, raiders: [first, second, third], step, said, flames, due } = akkhaFire(t, [[3673, 5410], BESIDE, AWAY]);
    room.applyEffect(first, 3);
    step(16);
    assert.deepEqual([said(first, ALIGHT.OUT), said(second, ALIGHT.OUT)], [[15], [16]]);
    room.applyEffect(first, 3);
    step(13);
    assert.deepEqual([said(second, ALIGHT.CAUGHT), said(first, ALIGHT.GAVE).filter((at) => at > 15)], [[1, 17], [17, 20, 23, 26, 29]], 'a new fire, a tick after the last went out');
    // The third joins at the second's last flame, and the first comes back once out: it doesn't go round again.
    first.place = AWAY;
    third.place = BESIDE;
    step(2);
    first.place = [3673, 5410];
    if (!together) second.place = AWAY;
    step(40);
    assert.deepEqual([said(first, ALIGHT.CAUGHT), said(second, ALIGHT.CAUGHT), said(third, ALIGHT.CAUGHT)], [[], [1, 17], [30]]);
    assert.deepEqual([flames(third), said(third, ALIGHT.GAVE)], [[32], together ? [32] : []], 'told only while somebody beside them burns');
    assert.equal(due.length, 0, 'and it is over');
  }
});

test('a burn is 2 or 3 at the raid level and path level', (t) => {
  // Raid level, path level, and the two numbers: 120 of 121 burns in rev 227 (553, 554, 581, 1753, 1757, 1759, 1838, 1845, 1852).
  for (const [raidLevel, pathLevel, low, high] of [[310, 0, 4, 6], [300, 3, 4, 7], [305, 4, 4, 7], [530, 0, 5, 7], [500, 1, 5, 7], [500, 3, 5, 8], [520, 4, 5, 8], [555, 5, 5, 8], [0, 0, 2, 3]]) {
    const { room, raiders: [raider], step } = akkhaFire(t, [[3673, 5410]], { raidLevel, pathLevel });
    for (let i = 0; i < 20; i++) {
      room.applyEffect(raider, 3);
      step(20);
    }
    const burns = raider.burns.map(([, damage]) => damage);
    assert.equal(burns.length, 100);
    assert.deepEqual([...new Set(burns)].sort(), [low, high], `raid level ${raidLevel}, path level ${pathLevel}`);
  }
});

test("the path level comes on top of the +150% cap for the elements in Akkha's room, and not for his other hits", (t) => {
  const everyRoll = rollEvery(t, require('../plugins/minigames/toa/Shared.TombsOfAmascut'));
  for (const [raidLevel, pathLevel, hits] of [
    [0, 0, [12, 13, 14, 15, 16]],
    [300, 3, [28, 30, 33, 35, 38]],
    [500, 0, [30, 32, 35, 37, 40]],
    [500, 3, [32, 34, 37, 40, 42]],
    [520, 4, [32, 35, 38, 40, 43]],
    [530, 5, [33, 36, 38, 41, 44]],
    [500, 6, [33, 36, 39, 42, 45]],
  ]) {
    const { room, raiders: [raider] } = akkhaFire(t, [[3673, 5410]], { raidLevel, pathLevel });
    const element = () => { room.elementHit(raider, 3, 'an orb'); return raider.burns.pop()[1]; };
    assert.deepEqual(everyRoll(element), hits, `raid level ${raidLevel}, path level ${pathLevel}`);
    assert.equal(room.maxHit(22), Math.floor(22 * underOneCap(raidLevel, pathLevel)), 'his other hits stay under one cap');
  }
});

test('Stay Vigilant keeps his style when he has not attacked since the last special', (t) => {
  const { room } = akkhaFixture(t);
  room.stayVigilant = true;
  const styles = t.mock.method(room, 'changeStyle', () => {});
  room.autosLeft = 0;
  room.changeStyleAtSpecial();
  assert.equal(styles.mock.callCount(), 1, 'five autos landed since the last special: he switches');
  assert.equal(room.autosLeft, 5, 'and the set is full again');
  room.changeStyleAtSpecial();
  assert.equal(styles.mock.callCount(), 1, 'none landed: he stays on his style, and the special still runs');
  room.stayVigilant = false;
  room.autosLeft = 7;
  room.changeStyleAtSpecial();
  assert.equal(styles.mock.callCount(), 2, 'without the invocation the style always changes');
});

test('an unstable orb that hits a player bursts and sounds where it hit', (t) => {
  const { room, player, runLater } = akkhaFixture(t);
  const orb = toaFakeNpc({ id: 11804, x: 3685, y: 5412, z: 1 });
  orb.__toaDirection = 'NORTH';
  room.unstableOrbs = new Set([orb]);
  room.challengePlayers = () => [player];
  player.getLocation = () => toaPoint(3685, 5412, 1);
  player.sent.length = 0;
  const despawned = t.mock.method(room, 'despawn', () => {});
  room.moveUnstableOrbs();
  assert.deepEqual(orb.graphics.map((graphic) => graphic.getId()), [2260], 'akkha_enrage_orb_impact');
  assert.deepEqual(orb.graphics.map((graphic) => [graphic.delay, graphic.height]), [[10, 158]], 'delay 10, height 158');
  assert.deepEqual(player.sent.filter(([key]) => key === 'sendAreaSound'),
    [['sendAreaSound', 5735, 3685, 5412, 1, 1, 10, 4]],
    'toa_akkha_unstable_orb_impact_01, range 4, delay 10 (live 2272)');
  assert.equal(room.unstableOrbs.size, 0);
  runLater();
  assert.equal(despawned.mock.callCount(), 1, 'then it vanishes');
});

test('the style switch is an area sound at him, and the blast sounds once a tick', (t) => {
  const { room, player, Shared } = akkhaFixture(t);
  player.sent.length = 0;
  room.changeStyle();
  assert.deepEqual(player.sent.filter(([key]) => key === 'sendAreaSound'),
    [['sendAreaSound', 5585, 3673, 5407, 1, 1, 0, 14]],
    'bcs_akh_spawn_02 at range 14 (live 2044, 2080, 2138)');
  let now = 500;
  t.mock.method(Shared, 'cycle', () => now);
  room.challengePlayers = () => [player];
  player.sent.length = 0;
  room.quadrantBlast(true, [0]);
  room.quadrantBlast(true, [1]);
  room.quadrantBlast(true, [2]);
  assert.equal(player.sent.filter(([key, id]) => key === 'sendSound' && id === 5727).length, 1,
    'three shadows slamming on one tick play one blast sound (live 2006)');
  now = 501;
  room.quadrantBlast(true, [3]);
  assert.equal(player.sent.filter(([key, id]) => key === 'sendSound' && id === 5727).length, 2,
    'the next tick has its own');
});

test('he stands in the arena in his spawn form and transforms on the challenge tick', (t) => {
  const { room, State, spawned } = akkhaFixture(t);
  assert.equal(spawned[0].id, Npcs.AKKHA, 'akkha_spawn (11789) is what the room adds');
  room.stage = State.STAGE.STARTED;
  room.onStart();
  assert.deepEqual(room.akkha.transforms, [Npcs.AKKHA_2], 'and akkha_melee (11790) lands on the challenge tick');
});

test('his boss bar and his shadows’ bars are live’s', (t) => {
  const { room } = akkhaFixture(t);
  assert.deepEqual(room.akkha.healthBar, { id: 19, width: 100 }, 'bar 19 on every form of his');
  room.spawnShadows(true);
  const shadows = room.shadows.filter(Boolean);
  assert.equal(shadows.length, 4);
  for (const shadow of shadows) assert.deepEqual(shadow.healthBar, { id: 12, width: 70 }, 'bar 12 on his shadows');
});

test('his enrage hops are telejumps, so he never blinks out of view for a tick', (t) => {
  const { room, runLater } = akkhaFixture(t);
  const moves = [];
  room.akkha.moveTo = (location) => moves.push(location);
  room.finalStand();
  runLater();
  runLater();
  assert.equal(room.akkha.jumps.length, 1, 'the hop onto his stand is a telejump (live 2237)');
  assert.deepEqual(moves, [], 'never a moveTo');
  const fakes = [null, toaFakeNpc({ id: 11798 }), toaFakeNpc({ id: 11798 }), toaFakeNpc({ id: 11798 })];
  room.fakes = fakes;
  room.realTile = 0;
  room.swapHits = 0;
  room.finalHit(3);
  runLater();
  assert.ok(room.akkha.jumps.length >= 2, 'and so is each swap');
  assert.deepEqual(moves, [], 'his model stays in view on the swap too');
});

/**
 * Akkha's registered combat method, as the engine holds it: the plugin's own `register` run against
 * a recording api, then the class it hands to `registerNpcCombatMethodProvider`.
 */
function akkhaCombatMethod(t) {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { CombatFactory } = require('../dist/game/content/combat/CombatFactory');
  const { Combat } = require('../dist/game/content/combat/Combat');
  const Akkha = require('../plugins/minigames/toa/Akkha.TombsOfAmascut');
  const providers = [];
  Akkha({
    core: PluginManager.getCoreApi(), emitCustomEvent: () => {},
    onCustomEvent() {}, onNpcImmune() {}, onNpcHitModify() {}, onNpcBeforeDeath() {}, onPlayerDealtDamage() {},
    registerNpcCombatMethodProvider: (ids, ctor) => providers.push({ ids, ctor }),
  });
  const entry = providers[providers.length - 1];
  return {
    method: new entry.ctor(), ids: entry.ids, CombatFactory, Combat,
    CanAttackResponse: require('../dist/game/content/combat/CombatFactory').CanAttackResponse,
  };
}

test('he never swings on a tick he steps, and his reach is the corner tile and the tile under him', (t) => {
  const { room, player, State } = akkhaFixture(t);
  const { method, ids, CombatFactory, Combat, CanAttackResponse } = akkhaCombatMethod(t);
  // The engine's own verdict on that refusal: the target is kept and the next tick re-tests reach.
  const transient = (response) => Combat.prototype.isTransientDenial.call({}, response);
  const asks = (npc, target) => CombatFactory.canAttack(npc, method, target, true, true);
  for (const id of [Npcs.AKKHA, Npcs.AKKHA_2, Npcs.AKKHA_3, Npcs.AKKHA_7]) {
    assert.ok(ids.includes(id), `${id} uses the room's mistakes`);
  }
  room.stage = State.STAGE.STARTED;
  const akkha = room.akkha;
  let stepped = false;
  akkha.getMovementQueue = () => ({ steppedThisWorldCycle: () => stepped });
  akkha.getSize = () => 1;
  const at = (x, y) => () => toaPoint(x, y, 1);
  akkha.getLocation = at(3673, 5407);
  // Beside him, timer ready, and he stepped this tick: live never swings on that tick (0 of 1,399).
  player.getLocation = at(3674, 5407);
  stepped = true;
  const denied = asks(akkha, player);
  assert.equal(denied, CanAttackResponse.COMBAT_METHOD_NOT_ALLOWED, 'no swing on a tick he steps');
  assert.equal(transient(denied), true,
    'the engine keeps the target and the next tick re-tests reach against the player’s new tile');
  // The same tiles on a tick he does not step: he swings.
  stepped = false;
  assert.equal(asks(akkha, player), CanAttackResponse.CAN_ATTACK, 'a tick he swings he does not move');
  // Ranged and magic obey the same rule.
  room.formIndex = 1;
  stepped = true;
  assert.equal(asks(akkha, player), CanAttackResponse.COMBAT_METHOD_NOT_ALLOWED, 'ranged too (0 of 1,399)');
  room.formIndex = 1;
  stepped = false;
  assert.equal(asks(akkha, player), CanAttackResponse.CAN_ATTACK);
  room.formIndex = 0;
  // The corner tile: live swings at a player diagonal to his footprint (1977, 19 of 20).
  player.getLocation = at(3674, 5408);
  assert.equal(asks(akkha, player), CanAttackResponse.CAN_ATTACK, 'the corner is in his reach');
  // The tile under him: live swings there too (2031, 9 of 10).
  player.getLocation = at(3673, 5407);
  assert.equal(asks(akkha, player), CanAttackResponse.CAN_ATTACK, 'so is the tile under him');
  // Two tiles off is out of melee reach, even though the engine's own range is 2 tiles.
  player.getLocation = at(3675, 5407);
  assert.equal(asks(akkha, player), CanAttackResponse.COMBAT_METHOD_NOT_ALLOWED, 'but not two tiles off');
  assert.equal(method.attackDistance(akkha), 2,
    'melee asks for 2 so the engine’s shared-edge rule stops deciding the corner');
  room.formIndex = 2;
  assert.equal(method.attackDistance(akkha), 10, 'magic keeps its 10');
  room.formIndex = 0;
  // The cleave uses the same reach: the corner and the player beside him, not the one 2 tiles off.
  const near = { getLocation: at(3674, 5407) };
  const corner = { getLocation: at(3674, 5408) };
  const far = { getLocation: at(3675, 5407) };
  room.challengePlayers = () => [near, corner, far];
  const landed = t.mock.method(room, 'landStyled', () => {});
  room.cleave(near);
  assert.deepEqual(landed.mock.calls.map((call) => call.arguments[0]), [near, corner],
    'the cleave reaches one tile of his footprint, corner included');
});

test('a memory blast’s damage lands a tick after it is sent, so a step out of it is forgiven', (t) => {
  const { room, player, queue } = akkhaFixture(t);
  const hits = [];
  player.getCombat = () => ({ reset() {}, getTarget: () => null,
    getHitQueue: () => ({ addPendingDamage: (parts) => hits.push(parts[0].getDamage()) }) });
  room.challengePlayers = () => [player];
  room.applyEffect = () => {};
  // The centre tile of quadrant 0, so the blast is at its nearest.
  let here = toaPoint(3681, 5408, 1);
  player.getLocation = () => here;
  room.quadrantBlast(false, [0]);
  assert.deepEqual(hits, [], 'nothing on the send tick: the player has that tick to move');
  assert.deepEqual(queue.map((entry) => entry.ticks), [1, 2], 'the near half at +1, the far half at +2');
  // Live: 6 of 6 players who left a blasted quadrant on the blast's own tick were not hit.
  here = toaPoint(3673, 5407, 1);
  for (const entry of queue.splice(0)) entry.action();
  assert.deepEqual(hits, [], 'a step out of the blasted quadrant is not punished');
  // A player who stays is hit a tick after the send (the one live hit landed at +1).
  here = toaPoint(3681, 5408, 1);
  room.quadrantBlast(false, [0]);
  const staying = queue.splice(0);
  staying[0].action();
  assert.equal(hits.length, 1, 'standing still takes it at +1');
  // The far half is the room's own model, not a measurement: no live hit landed on a far tile.
  here = toaPoint(3690, 5409, 1);
  room.quadrantBlast(false, [0]);
  const [nearHalf, farHalf] = queue.splice(0);
  nearHalf.action();
  assert.equal(hits.length, 1, 'a far tile is not hit with the near half');
  farHalf.action();
  assert.equal(hits.length, 2, 'the far half lands at +2');
});

test('the living shadows do not block him, and he still holds his own tiles', (t) => {
  const { room, Shared } = akkhaFixture(t);
  const { NPC } = Shared.core();
  assert.equal(NPC.WALK_THROUGH_NPCS_FLAG, 'movement:walk-through-npcs');
  assert.ok(room.akkha.flags.includes(NPC.WALK_THROUGH_NPCS_FLAG),
    'he steps onto NPCs (his footprint enters a shadow 9 times in a live kill)');
  // The engine's own predicates, fed his flag set.
  const engine = (name) => NPC.prototype[name].call({
    pet: false,
    hasFlag: (flag) => room.akkha.flags.includes(flag),
    isOutsideEntityCollision: () => false,
  });
  assert.equal(engine('canWalkThroughNPCs'), true, 'so the engine lets him stand on a shadow’s own tile');
  assert.equal(engine('holdsNpcFlag'), true, 'and he keeps his own NPC tiles');
});

test('the shadows line comes one tick after the crossing hit, in the real tick order', (t) => {
  const { room, player, State, queue } = akkhaFixture(t);
  room.stage = State.STAGE.STARTED;
  room.akkha.max = 1090;
  room.akkha.hitpoints = 1090;
  room.lastHp = 1090;
  player.messages.length = 0;
  room.tick();
  assert.deepEqual(player.messages, [], 'no hit has crossed a threshold yet');
  // The crossing hit lands after that tick and stops exactly on the floor (live 872 of 1,090).
  room.akkha.hitpoints = 872;
  room.tick();
  assert.deepEqual(player.messages, ['@mes_hl_mag@Shadows appear throughout the room!</col>'],
    'on the tick after the hit, as live (1867 -> 1868, 4 of 4)');
  assert.equal(room.shadows.filter(Boolean).length, 4, 'and the shadows are there with them');
  assert.equal(queue.filter((entry) => entry.ticks === 1).length, 0,
    'nothing is deferred a further tick, which put the lines at +2');
});

test('an unstable orb slides, faces its own direction, and ends at a wall without a burst', (t) => {
  const { room, player, Shared, queue, runLater } = akkhaFixture(t);
  const { Direction } = Shared.core();
  const FACING = { NORTH: Direction.NORTH, NORTH_EAST: Direction.NORTH_EAST, EAST: Direction.EAST,
    SOUTH_EAST: Direction.SOUTH_EAST, SOUTH: Direction.SOUTH, SOUTH_WEST: Direction.SOUTH_WEST,
    WEST: Direction.WEST, NORTH_WEST: Direction.NORTH_WEST };
  const spawned = [];
  room.spawn = (id, tile, options) => {
    const npc = toaFakeNpc({ id, x: tile.x, y: tile.y, z: 1 });
    spawned.push({ npc, options, tile });
    return npc;
  };
  room.spawnUnstableOrbs();
  assert.ok(spawned.length >= 3 && spawned.length <= 6, 'a batch of 3 to 6');
  for (const { npc, options } of spawned) {
    const facing = FACING[npc.__toaDirection];
    // The client shows the spawnangle: it must be the direction the orb travels, not always south.
    assert.deepEqual([Direction.valueOf(options.face).getX(), Direction.valueOf(options.face).getY()],
      [facing.getX(), facing.getY()], `${npc.__toaDirection} spawns facing where it goes`);
  }
  // A rim start the floor check refuses still takes its first step: live starts orbs there too.
  const orb = spawned[0].npc;
  const start = orb.getLocation();
  const stepped = FACING[orb.__toaDirection];
  t.mock.method(Shared, 'floorFree', () => false);
  room.unstableOrbs = new Set([orb]);
  room.moveUnstableOrbs();
  assert.deepEqual(orb.moves, [[start.getX() + stepped.getX(), start.getY() + stepped.getY()]],
    'born on the rim, it moves inwards on its first tick (18 of 63 died here instead)');
  // From the next step a wall ends it, silently: no 2260, no sound, and it is gone a tick later.
  const despawned = t.mock.method(room, 'despawn', () => {});
  const sounds = player.sent.length;
  room.moveUnstableOrbs();
  assert.equal(orb.moves.length, 1, 'it does not step into the wall');
  assert.deepEqual(orb.graphics, [], 'a wall leaves no akkha_enrage_orb_impact (live: 57 of 58 end silently)');
  assert.equal(player.sent.length - sounds, 0, 'and no sound');
  assert.equal(room.unstableOrbs.size, 0);
  assert.deepEqual(queue.map((entry) => entry.ticks), [1], 'it vanishes a tick later');
  runLater();
  assert.equal(despawned.mock.callCount(), 1, 'gone, silently');
});

test('his hit reaction goes out on a hit that deals damage and never on one that was blocked to nothing', (t) => {
  const { room, player, Shared } = akkhaFixture(t);
  const filterDamage = require('../plugins/minigames/toa/Akkha.TombsOfAmascut')._test.filterDamage;
  const { CombatType } = Shared.core();
  const hit = (damage, type) => Object.assign(damageHit(damage), { getCombatType: () => type, getAttacker: () => player });
  const reactions = () => player.sent.filter(([key, id]) => key === 'sendAreaSound' && id === 5688).length;
  room.style = 'melee';
  room.isImmune = () => false;
  room.clampToFloor = () => {};
  // Live (930108): 0 of the 30 ticks where he or a shadow took only a 0 carry 5688, 116 of the 128 with damage one.
  player.sent.length = 0;
  filterDamage({ npc: room.akkha, hit: hit(10, CombatType.MELEE) });
  assert.equal(reactions(), 0, 'the prayed style is blocked to 0: no reaction');
  filterDamage({ npc: room.akkha, hit: hit(10, CombatType.RANGED) });
  assert.equal(reactions(), 1, 'another style lands: one reaction');
  room.isImmune = () => true;
  filterDamage({ npc: room.akkha, hit: hit(10, CombatType.RANGED) });
  assert.equal(reactions(), 1, 'while he is immune the hit is a 0 and sends none');
});

test('the killing blow in the final stand does not count towards a hop', (t) => {
  const { room, player, runLater, Shared } = akkhaFixture(t);
  const filterDamage = require('../plugins/minigames/toa/Akkha.TombsOfAmascut')._test.filterDamage;
  room.standing = true;
  room.standReady = true;
  room.fakes = [null, toaFakeNpc({ id: Npcs.AKKHAS_SHADOW_2 }), toaFakeNpc({ id: Npcs.AKKHAS_SHADOW_2 }),
    toaFakeNpc({ id: Npcs.AKKHAS_SHADOW_2 })];
  room.realTile = 0;
  room.swapHits = 0;
  const { CombatType } = Shared.core();
  // A melee hit from the player, as the engine hands one to the hit-modify hook.
  const hit = (damage) => Object.assign(damageHit(damage),
    { getCombatType: () => CombatType.MELEE, getAttacker: () => player });
  room.akkha.hitpoints = 21;
  room.akkha.animations.length = 0;
  filterDamage({ npc: room.akkha, hit: hit(21) });
  assert.equal(room.swapHits, 0, 'the killing blow is not one of the hits that move him (live 2275)');
  assert.deepEqual(room.akkha.animations, [], 'so there is no vanish on the kill tick');
  runLater();
  assert.deepEqual(room.akkha.jumps, [], 'and no hop: he dies where he stood');
  // A hit that does not reach his hitpoints still counts, and three of them swap him.
  room.akkha.hitpoints = 40;
  room.akkha.jumps.length = 0;
  filterDamage({ npc: room.akkha, hit: hit(5) });
  filterDamage({ npc: room.akkha, hit: hit(5) });
  filterDamage({ npc: room.akkha, hit: hit(5) });
  assert.equal(room.swapHits, 0, 'three hits (2 + one more per player) are the swap');
  assert.equal(room.akkha.jumps.length, 0, 'the hop is a tick later');
  runLater();
  assert.equal(room.akkha.jumps.length, 1, 'and it happens on a hit that is not the kill');
});

test('the room’s lines use the client’s highlight tags, and an orb’s spawn sound is at the orb', (t) => {
  const { room, player, Shared, runLater } = akkhaFixture(t);
  room.challengePlayers = () => [player];
  player.messages.length = 0;
  room.spawnShadows(true);
  room.sayImmune(player);
  room.finalStand();
  runLater();
  room.trailTicks = 21;
  room.tickTimers();
  room.trailTicks = 1;
  room.tickTimers();
  assert.ok(player.messages.every((message) => !message.includes('<col=')),
    'live sends the client’s tags, never a hardcoded colour');
  assert.deepEqual(player.messages.map((message) => message.match(/@mes_hl_\w+@/)?.[0]),
    ['@mes_hl_mag@', '@mes_hl_mag@', '@mes_hl_mag@', '@mes_hl_pur@', '@mes_hl_gre@'],
    'immune and the shadows magenta, the orbs purple and their end green');
  // The trail orb's spawn sound 5722 is an area sound of range 4 at the orb, not a synth on the player.
  t.mock.method(Shared, 'floorFree', () => true);
  player.sent.length = 0;
  room.trailOrbs = new Map();
  room.spawnTrailOrb(toaPoint(3682, 5409, 1), player);
  assert.deepEqual(player.sent.filter(([key]) => key === 'sendAreaSound'),
    [['sendAreaSound', 5722, 3682, 5409, 1, 1, 0, 4]], 'toa_akkha_trail_orb_spawn at range 4');
  assert.equal(player.sent.filter(([key]) => key === 'sendSound').length, 0, 'and not a synth');
});

test('his track takes over the arena’s ambience from the challenge start', (t) => {
  const { room, player, State } = akkhaFixture(t);
  const het = hetFixture(t);
  // The Path of Het plays toa_path_het (732) while its puzzle is on, and the ambience around it.
  assert.equal(het.room.getMusicTrack(het.player), 730, 'toa_ambience before the Path of Het starts');
  // The arena: the raid's ambience until the challenge, his own track from it, the ambience after the kill.
  assert.equal(room.getMusicTrack(player), 730, 'toa_ambience before the challenge starts (live 1804-1829)');
  room.stage = State.STAGE.STARTED;
  assert.equal(room.getMusicTrack(player), 739, 'toa_boss_akkha from the start (live 1830 -> 1832)');
  room.stage = State.STAGE.COMPLETED;
  assert.equal(room.getMusicTrack(player), 730, 'and the ambience is back after the kill (live 2279)');
});

test('the seal’s mining damage reaches both of the raid’s damage counters', (t) => {
  const { room, player, State, Shared, runLater } = hetFixture(t);
  const member = { points: 0, roomPoints: 0, roomScores: [], tallies: {}, damageDone: 0, roomDamageDone: 0, ghost: false };
  room.raid.member = () => member;
  const { ItemIdentifiers: Items } = require('../dist/util/ItemIdentifiers');
  Object.assign(player, {
    getSkillManager: () => ({ getMaxLevel: () => 99, getCombatLevel: () => 126, getCurrentLevel: () => 99, addExperiences() {} }),
    getEquipment: () => ({ getItems: () => [] }),
    getInventory: () => ({ contains: (id) => id === Items.RUNE_PICKAXE, getItems: () => [{ getId: () => Items.RUNE_PICKAXE, getAmount: () => 1 }], getValidItems: () => [], getFreeSlots: () => 1, adds() {}, delete() {} }),
    getMovementQueue: () => ({ size: () => 0 }),
  });
  room.stage = State.STAGE.STARTED;
  room.weakenedTicks = 10;
  room.sealHealth = 5;
  room.seal = toaFakeNpc({ id: 11706, x: 3679, y: 5279, z: 0 });
  room.complete = () => {};
  player.sent.length = 0;
  room.destroySeal(player);
  runLater();
  runLater();
  assert.equal(member.damageDone > 0, true, 'the raid’s total counts the mining damage');
  assert.equal(member.roomDamageDone, member.damageDone, 'and so does this challenge’s counter');
  assert.deepEqual(player.sent.filter(([key]) => key === 'sendVarbit').map(([, id, value]) => [id, value]),
    [[Shared.VARBIT.DAMAGE_DONE, member.damageDone], [Shared.VARBIT.DAMAGE_DONE_CURRENT, member.roomDamageDone]],
    'both varbits go out, as they do for a landed hit');
});
})();
(() => {
// ---------------------------------------------------------------------------------------------
// The Wardens: the shield's splats, the obelisk's skulls, the siphons and their shockwave, the
// last phase's floor and Amascut, and the three phantoms that were silent.

/** A tile with the Location semantics the room's helpers use (transform, distance, equals). */
const wardensPoint = (x, y, z = 1) => new (require('../dist/game/model/Location').Location)(x, y, z);

/** The raid's area, which every actor in it is in, as real ones are. */
const wardensArea = { add() {}, detach() {} };
const inWardensArea = { getArea: () => wardensArea, getPrivateArea: () => wardensArea };

/** A stand-in NPC: the room tells it what to do and the test reads it back. */
function wardensNpc({ id = 0, x = 3797, y = 5152, z = 1, hitpoints = 1000 } = {}) {
  const npc = {
    id, hitpoints, max: hitpoints, x, y, z, bar: null, barShown: 0, points: 1,
    graphics: [], animations: [], transforms: [], faced: [], steps: [], moves: [], took: [],
    ...inWardensArea,
    getLocation: () => wardensPoint(npc.x, npc.y, npc.z),
    getId: () => id,
    getSize: () => 1,
    getHitpoints: () => npc.hitpoints,
    setHitpoints: (value) => { npc.hitpoints = value; return npc; },
    getMaxHitpoints: () => npc.max,
    setMaxHitpoints: (value) => { npc.max = value; return npc; },
    setDefenceLevel() {}, setDefenceBonusOverrides() {}, setUntargetable() {}, setFlag() {},
    setNpcTransformationId: (form) => npc.transforms.push(form),
    setHealthBar: (bar) => { npc.bar = bar; },
    showHealthBar: () => { npc.barShown += 1; },
    setHealthBarVisible: (visible) => { visible = visible !== false; npc.barVisible = visible; },
    isHealthBarVisible: () => npc.barVisible !== false,
    performAnimation: (animation) => npc.animations.push({ id: animation?.getId?.() ?? animation, delay: animation?.getDelay?.() ?? 0 }),
    performGraphic: (graphic) => npc.graphics.push({ id: graphic?.getId?.() ?? graphic, height: graphic?.height ?? 0, delay: graphic?.delay ?? 0 }),
    setPositionToFace: (location) => npc.faced.push([location?.getX?.(), location?.getY?.()]),
    showHeadbar() {}, removeHeadbar() {}, showHitsplat() {},
    moveTo: (location) => { npc.x = location.getX(); npc.y = location.getY(); return npc; },
    // A teleport with its glide: the tile moves at once and the client slides, as `NPC.exactMove`.
    exactMove: (destination, options = {}) => {
      const offsetX = options.endOffsetX ?? 0;
      const offsetY = options.endOffsetY ?? 0;
      npc.moves.push({
        from: [npc.x, npc.y],
        to: [destination.getX(), destination.getY()],
        ends: [destination.getX() + offsetX, destination.getY() + offsetY],
        options,
      });
      npc.x = destination.getX();
      npc.y = destination.getY();
      return npc;
    },
    getMovementQueue: () => ({ setBlockMovement() {}, reset() {}, addSteps: (location) => npc.steps.push(location) }),
    getCombat: () => ({ reset() {}, getHitQueue: () => ({ addPendingDamage: (hits) => npc.took.push(...hits) }) }),
    isRegistered: () => true,
  };
  return npc;
}

/** The raid a room reaches through: its players, its settings, and the writes it makes. */
function wardensRaid(players, invocations = []) {
  const raid = {
    players, original: new Set(players), pathLevels: [0, 0, 0, 0],
    settings: { isActive: (key) => invocations.includes(key), mode: 'Expert', raidLevel: 355 },
    area: wardensArea,
    member: () => ({ points: 0, roomPoints: 0, roomScores: [], tallies: {}, damageDone: 0, ghost: false }),
    addPoints() {}, tally() {}, failTask() {}, completeTask() {}, startChallengeState() {},
    scale() {}, hitpointFactor: () => 1, damageFactor: () => 1, refreshHudStates() {}, sendHud() {},
    buildRoom: () => null, pathLevel: () => 0,
  };
  raid.roomFor = () => raid.room;
  return raid;
}

/** A raider whose packets, damage and tile the room's calls land on. */
function wardensPlayer(name, x, y) {
  const player = boardPlayer(name, { x, y, z: 1 });
  player.at = { x, y };
  player.damage = [];
  Object.assign(player, {
    ...inWardensArea,
    getHitpoints: () => 99,
    getLocation: () => wardensPoint(player.at.x, player.at.y),
    getSize: () => 1,
    place: (nx, ny) => { player.at = { x: nx, y: ny }; },
    performAnimation() {}, performGraphic() {}, resetAttributes() {},
    setPositionToFace() {},
    getCombat: () => ({
      reset() {}, setAttackDelay() {},
      getHitQueue: () => ({ addPendingDamage: (hits) => player.damage.push(hits.reduce((sum, hit) => sum + hit.getDamage(), 0)) }),
    }),
  });
  return player;
}

/**
 * One of the two Wardens rooms off its real prototype, with its scheduling, graphics, objects and
 * spawns recorded so a test can drive it a tick at a time.
 */
function wardensFixture(t, { room = 'WARDENS_P1', players = 1, at = [3805, 5154], invocations = [], emits = () => {} } = {}) {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Wardens = require('../plugins/minigames/toa/Wardens.TombsOfAmascut');
  CachePipeline.initialize();
  // The plugin's own hooks, registered as the server registers them, so the hit tests drive the
  // real `onNpcHitModify` handler rather than a copy of it.
  const { api, calls } = recordingApi();
  t.mock.method(State, 'registerRoom', () => {});
  t.mock.method(State, 'onRaidArea', () => {});
  Wardens(api);
  const hitModify = calls.find(({ name }) => name === 'onNpcHitModify').args[0];
  const combatMethods = calls.find(({ name }) => name === 'registerNpcCombatMethodProvider').args;
  const clock = { cycle: 100 };
  Shared.bind({
    core: { ...PluginManager.getCoreApi(), World: { getProcessCycle: () => clock.cycle } },
    emitCustomEvent: (name, event) => emits(name, event), removeNpc: () => {}, spawnNpc: () => null,
  });
  const members = Array.from({ length: players }, (_, index) => wardensPlayer(`Warden${index + 1}`, at[0] + index, at[1]));
  const raid = wardensRaid(members, invocations);
  const RoomClass = room === 'WARDENS_P1' ? Wardens._test.WardensRoom : Wardens._test.WardensFinalRoom;
  const instance = new RoomClass(raid, Shared.ROOMS[room]);
  raid.room = instance;
  const queue = [];
  const graphics = [];
  const spawns = [];
  const objects = [];
  const animations = [];
  instance.stage = State.STAGE.STARTED;
  instance.diedBefore = new Set();
  instance.roomPlayers = () => members;
  instance.challengePlayers = (filter) => members.filter(filter ?? (() => true));
  instance.later = (ticks, action) => queue.push({ ticks, action });
  instance.repeat = (ticks, action) => queue.push({ ticks, action, repeat: true });
  instance.graphic = (id, location, options = {}) => graphics.push({ id, x: location.x ?? location.getX(), y: location.y ?? location.getY(), ...options });
  instance.animateTraps = (tiles, id, animation) => animations.push({ id, animation, count: tiles.length });
  instance.setObject = (id, tile, type, face) => objects.push({ id, x: tile.x, y: tile.y, type, face });
  instance.spawn = (id, tile, options = {}) => {
    const npc = wardensNpc({ id, x: tile.x, y: tile.y, z: tile.z });
    // As `Raid.Room.spawn`: what the room pays per damage on this NPC.
    npc.points = options.points ?? 1;
    npc.__toaPoints = options.points ?? 1;
    spawns.push(npc);
    return npc;
  };
  t.after(() => {
    raid.players = [];
    toaApi();
  });
  const runLater = () => {
    const pending = queue.splice(0);
    for (const entry of pending) entry.action();
    return pending.map((entry) => entry.ticks);
  };
  const areaSounds = () => members.flatMap((player) => player.sent.filter(([key]) => key === 'sendAreaSound'));
  return {
    room: instance, raid, players: members, Shared, State, clock, queue, graphics, spawns, objects, animations,
    runLater, areaSounds, hitModify, combatMethods, calls,
  };
}

/**
 * What the engine hands `onNpcHitModify`: a real `PendingHit` on real entities. Its parts are the
 * only place `setSplatTypes` and `isMaxHit` exist - the wrapper has neither - so a stand-in hit
 * here is exactly how the first version of these tests passed while the hook did nothing.
 */
function wardensRealHit(t, { damage, style, npcId, x = 3797, y = 5152, hitpoints = 1000 }) {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const core = PluginManager.getCoreApi();
  const { Player } = require('../dist/game/entity/impl/player/Player');
  CachePipeline.initialize();
  new NpcDefinitionLoader().load();
  const player = new Player(null, wardensPoint(x + 8, y));
  player.getPacketSender = () => new Proxy({}, { get: () => () => {} });
  player.setRegistered(true);
  player.setHitpoints(99);
  player.setNeedsPlacement(false);
  const npc = core.NPC.create(npcId, wardensPoint(x, y));
  npc.setRegistered(true);
  npc.setNeedsPlacement(false);
  // The hit is capped to what its target has left, so it needs hitpoints of its own.
  npc.setMaxHitpoints(hitpoints);
  npc.setHitpoints(hitpoints);
  const method = new (class extends core.CombatMethod {
    type() { return style; }
  })();
  const hit = new core.PendingHit(player, npc, method, {
    delay: 0, damage, rollAccuracy: false, experience: false, handleAfterHitEffects: false,
  });
  t.after(() => {
    npc.setRegistered(false);
    player.setRegistered(false);
  });
  return { npc, hit, core };
}

test('a shield hit shows live’s splat 53 and a max hit 55, through the hit-modify event', (t) => {
  const { room, Shared, hitModify } = wardensFixture(t);
  const { NpcIdentifiers: Ids, CombatType } = Shared.core();
  const { npc, hit } = wardensRealHit(t, { damage: 17, style: CombatType.MAGIC, npcId: Ids.ELIDINIS_WARDEN_3 });
  room.moving = npc;
  room.forms = { magic: Ids.ELIDINIS_WARDEN_3, ranged: Ids.ELIDINIS_WARDEN_4 };
  room.down = false;
  npc.__toaRoom = room;
  hitModify({ npc, hit });
  assert.deepEqual(hit.getHits().map((part) => [part.getSplatType(true), part.getSplatType(false)]), [[53, 16]],
    '91 shield hits in live’s kill are 87 x 53 and 4 x 55, and 53 in 42 of 42 fights');
  // A max hit is the part that rolled its own maximum, which is what the roll sets.
  const { npc: other, hit: max } = wardensRealHit(t, { damage: 17, style: CombatType.MAGIC, npcId: Ids.ELIDINIS_WARDEN_3 });
  max.getHits()[0].setRolledMaximum(17);
  room.moving = other;
  other.__toaRoom = room;
  hitModify({ npc: other, hit: max });
  assert.deepEqual(max.getHits().map((part) => [part.getSplatType(true), part.getSplatType(false)]), [[55, 16]],
    'a max hit gets its own splat, which live sends in 22 of those fights');
});

test('a wrong style on the shield or a siphon is the block splat, and melee on a siphon is capped at 1', (t) => {
  const { room, hitModify, Shared } = wardensFixture(t);
  const { NpcIdentifiers: Ids, CombatType } = Shared.core();
  const { npc, hit } = wardensRealHit(t, { damage: 17, style: CombatType.RANGED, npcId: Ids.ELIDINIS_WARDEN_3 });
  room.moving = npc;
  room.forms = { magic: Ids.ELIDINIS_WARDEN_3, ranged: Ids.ELIDINIS_WARDEN_4 };
  room.down = false;
  npc.__toaRoom = room;
  assert.equal(room.movingImmune(CombatType.RANGED), true);
  hit.getBlockedDamage = () => 17;
  hitModify({ npc, hit });
  assert.equal(hit.getTotalDamage(), 0, 'a wrong style still does nothing');
  assert.deepEqual(hit.getHits().map((part) => [part.getSplatType(true), part.getSplatType(false)]), [[12, 13]],
    'and shows the block splat, not the engine’s red zero');

  const { room: final, hitModify: siphonHit } = wardensFixture(t, { room: 'WARDENS_P3' });
  const siphonId = Ids.COL_00FFFF_ENERGY_SIPHON_COL;
  const { npc: siphon, hit: magic } = wardensRealHit(t, { damage: 9, style: CombatType.MAGIC, npcId: siphonId });
  siphon.__toaSiphon = { location: wardensPoint(3933, 5162), spent: false };
  siphon.__toaRoom = final;
  siphonHit({ npc: siphon, hit: magic });
  assert.equal(magic.getTotalDamage(), 0, 'only melee breaks a siphon');
  assert.deepEqual(magic.getHits().map((part) => [part.getSplatType(true), part.getSplatType(false)]), [[12, 13]],
    'live shows 12 on a siphon 100 times over 42 fights, beside 13 x62');
  const { npc: struck, hit: melee } = wardensRealHit(t, { damage: 9, style: CombatType.MELEE, npcId: siphonId });
  struck.__toaSiphon = { location: wardensPoint(3933, 5162), spent: false };
  struck.__toaRoom = final;
  siphonHit({ npc: struck, hit: melee });
  assert.equal(melee.getTotalDamage(), 1, 'a siphon stands on one hitpoint');
});

test('each core hit puts live’s 43 on the exposed Warden in the same tick, five times the damage', (t) => {
  const { room, hitModify, Shared } = wardensFixture(t);
  const { NpcIdentifiers: Ids, CombatType } = Shared.core();
  const { npc: moving } = wardensRealHit(t, { damage: 5, style: CombatType.MELEE, npcId: Ids.ELIDINIS_WARDEN_5 });
  const { npc: struck, hit } = wardensRealHit(t, { damage: 5, style: CombatType.MELEE, npcId: Ids.COL_00FFFF_CORE_COL });
  moving.setMaxHitpoints(6080);
  moving.setHitpoints(6080);
  room.moving = moving;
  room.core = struck;
  room.down = true;
  room.realTotal = 6080;
  room.realHp = 6080;
  moving.__toaRoom = room;
  struck.__toaRoom = room;
  hitModify({ npc: struck, hit });
  const dealt = hit.getTotalDamage();
  assert.ok(dealt > 0);
  // And the core's own splat is the 43 too, on both sides (930108 tick 2577: 43 of 53 beside 43 of 265).
  assert.deepEqual(hit.getHits().map((part) => [part.getSplatType(true), part.getSplatType(false)]),
    hit.getHits().map(() => [43, 43]), 'the core’s own hit carries live’s 43 for the attacker and for the others');
  assert.equal(moving.getHitpoints(), 6080 - dealt * 5, 'five times the core’s damage, on the tick of the hit');
  assert.deepEqual(moving.getTickHits().map((part) => [part.getDamage(), part.getSplatType(true)]), [[dealt * 5, 43]],
    'one 43 splat of five times that carries it, as each of live’s 22 core hits has it');
  assert.equal(moving.getCombat().getHitQueue().getQueuedDamage(), 0,
    'and nothing is left to land a tick later with the engine’s own 17');
});

test('the skulls spawn on live’s trough tiles and glide on, and a player one tile off bursts one a tick later', (t) => {
  const { room, spawns, players } = wardensFixture(t, { at: [3806, 5154] });
  const warden = () => ({ key: 'elidinis', npc: null, percent: 0, pause: 0, stage: -1, fullCharges: 0 });
  room.phase = 0;
  room.orbTicks = 1;
  room.orbIndex = { elidinis: 0, tumeken: 0 };
  room.orbs = new Set();
  room.wardens = { elidinis: warden(), tumeken: { ...warden(), key: 'tumeken' } };
  room.obelisk = wardensNpc({ id: 11751 });
  room.tickOrbSpawns();
  assert.deepEqual(spawns.map(({ x, y }) => [x, y]), [[3805, 5154], [3811, 5154]],
    'both orbs are added on live’s trough tiles, not one tile in from them');
  room.moveOrbs();
  assert.deepEqual(players[0].damage, [],
    'an orb holds its trough tile on its add tick: live glides it out and bursts a blocked one at +1');
  // One glide on the add tick, out of the trough and onto the orb's own tile.
  assert.deepEqual(spawns[0].moves.map(({ from, ends, options }) => [from, ends, options.angle]),
    [[[3806, 5154], [3805, 5154], 512]], 'the add carries an exact_move straight outward, from a tile back');
  assert.deepEqual([spawns[0].x, spawns[0].y], [3805, 5154], 'the orb is still on its trough tile');
  room.moveOrbs();
  assert.deepEqual(players[0].damage, [3], 'a player one tile off bursts the orb beside them a tick later');
  assert.deepEqual(spawns[0].animations.map(({ id }) => id), [9735],
    'fx_wardens_energy_death01 as the orb’s own sequence, not a graphic on the tile');
  assert.equal(room.orbs.size, 2, 'and it lives out the tick, as live deletes it a tick after the sequence');
  room.moveOrbs();
  assert.equal(room.orbs.size, 1, 'gone the tick after');
  assert.deepEqual(players[0].damage, [3], 'without a second 3');
});

test('a skull that gets through is a miss: two tiles away is out of reach, and nothing punishes it', (t) => {
  const { room, players } = wardensFixture(t, { at: [3809, 5154] });
  const warden = () => ({ key: 'elidinis', npc: null, percent: 0, pause: 0, stage: -1, fullCharges: 0 });
  room.phase = 0;
  room.orbIndex = { elidinis: 0, tumeken: 0 };
  room.wardens = { elidinis: warden(), tumeken: { ...warden(), key: 'tumeken' } };
  const orb = wardensNpc({ id: 11769, x: 3806, y: 5154 });
  room.orbs = new Set([{ npc: orb, path: [[3806, 5154]], index: 0, warden: room.wardens.elidinis, charged: false }]);
  room.moveOrbs();
  assert.deepEqual(players[0].damage, [], 'a player two tiles off is not in reach: live never absorbed past one');
  assert.equal(orb.moves.length, 1, 'and the orb keeps to its route');
  room.orbs = new Set([{ npc: orb, path: [], index: 0, warden: room.wardens.elidinis, charged: false }]);
  room.moveOrbs();
  room.moveOrbs();
  assert.deepEqual(players[0].damage, [], '0 of live’s 1153 unblocked skulls touched a player');
  // A player standing on the trough tile keeps the orb from coming at all.
  const { room: other, spawns, players: [sitting] } = wardensFixture(t, { at: [3805, 5154] });
  other.phase = 0;
  other.orbs = new Set();
  other.orbIndex = { elidinis: 0, tumeken: 0 };
  other.wardens = { elidinis: warden(), tumeken: { ...warden(), key: 'tumeken' } };
  other.obelisk = wardensNpc({ id: 11751 });
  other.tickOrbSpawns();
  assert.deepEqual(sitting.damage, [3], 'standing on the tile takes the 3');
  assert.deepEqual(spawns.map(({ x, y }) => [x, y]), [[3811, 5154]], 'and that side sends no orb at all');
});

test('a siphon set of N stands for 2N+4 ticks, and its shockwave hits once, as it reaches the player', (t) => {
  const { room, players, clock, runLater } = wardensFixture(t, { room: 'WARDENS_P3', at: [3936, 5161] });
  room.phase = 2;
  room.warden = wardensNpc({ id: 11762, x: 3934, y: 5152, hitpoints: 500 });
  room.warden.setMaxHitpoints(1000);
  room.skullAttack = true;
  room.phantoms = [];
  assert.deepEqual([4, 5, 6, 7].map((n) => room.siphonTicks(n)), [12, 14, 16, 18],
    'live’s 12/14/16/18 for sets of 4/5/6/7: exact in 6 of 172 sets, and no set in the corpus exceeds it');
  clock.cycle = 200;
  room.spawnSiphons([[3933, 5162], [3936, 5164], [3939, 5162], [3936, 5160]].map(([x, y]) => wardensPoint(x, y)));
  assert.equal(room.skullTimer, 12, 'twelve ticks for four siphons');
  for (const siphon of room.siphons.slice(1)) siphon.__toaSiphon.spent = true;
  runLater();
  runLater();
  clock.cycle = 211;
  room.tick();
  assert.deepEqual(players[0].damage, [], 'eleven ticks in, the set still stands');
  clock.cycle = 212;
  room.tick();
  assert.deepEqual(players[0].damage, [], 'the wave fires at +12, and travels out from the centre');
  runLater();
  assert.deepEqual(players[0].damage, [8], 'one wave deals one hit, 8 a siphon left, as 122 of live’s 130 sets do');
});

test('a siphon is heard landing and on every feeding, faces north out of the obelisk, and turns south on the hit', (t) => {
  const { room, runLater, areaSounds, players } = wardensFixture(t, { room: 'WARDENS_P3' });
  room.phase = 2;
  room.warden = wardensNpc({ id: 11762, x: 3934, y: 5152 });
  room.skullAttack = true;
  room.spawnSiphons([[3933, 5162], [3936, 5160]].map(([x, y]) => wardensPoint(x, y)));
  const landed = areaSounds().filter(([, id]) => id === 6159)
    .map(([, , x, y, , , , range]) => [x, y, range]);
  assert.deepEqual(landed, [[3933, 5162, 6], [3936, 5160, 6]],
    'blue_orb_landing at range 6 on each siphon’s own tile, 22 of them in one live room');
  assert.deepEqual(room.siphons[0].faced, [[3933, 5163]],
    'added facing the tile north of itself: 1316 of 1316 live adds do');
  for (const player of players) player.sent.length = 0;
  runLater();
  runLater();
  const pulses = areaSounds().filter(([, id]) => id === 6230).map(([, , x, y, , , , range]) => [x, y, range]);
  assert.deepEqual(pulses, [[3933, 5162, 7], [3936, 5160, 7], [3933, 5162, 7], [3936, 5160, 7]],
    'phase3_red_projectiles at range 7 on each siphon, once per feeding: 170 a live room, none before');
  room.siphonBroken(room.siphons[0]);
  assert.deepEqual(room.siphons[0].faced, [[3933, 5163]], 'the turn waits a tick, with the red transformation');
  runLater();
  assert.deepEqual(room.siphons[0].faced.at(-1), [3933, 5161],
    'a damaged siphon turns to the Warden’s side, the tile south of it: 1070 of 1070 look that way');
  assert.deepEqual(room.siphons[0].transforms, [11773], 'and goes red on the same tick');
});

test('a siphon is spawned for the raid’s own points, not zero', (t) => {
  const { room, spawns, State, raid } = wardensFixture(t, { room: 'WARDENS_P3' });
  room.phase = 2;
  room.warden = wardensNpc({ id: 11762, x: 3934, y: 5152 });
  room.skullAttack = true;
  room.spawnSiphons([[3933, 5162], [3936, 5160]].map(([x, y]) => wardensPoint(x, y)));
  const siphons = spawns.filter(({ id }) => id === room.siphons[0].id);
  assert.equal(siphons.length, 2);
  // One sample, kept as one: a siphon is worth the raid's own 1x, where the room paid 0 and cost a
  // whole set's points.
  assert.deepEqual(siphons.map((npc) => State.Room.prototype.pointsPerDamage.call(raid, npc)), [1, 1],
    'a siphon pays the raid’s own points per damage');
});

test('a hit siphon keeps its north facing through the hit tick, then turns with its red form on the next one', (t) => {
  // The room already did this before the round-3 note that asked for the turn a tick earlier, so
  // this is a guard: it drives the engine's own before-death hook and the room's scheduler rather
  // than `siphonBroken`, and it pins the pair to one tick. Live turns the siphon to the tile south
  // of itself AND transforms it to red on the same tick, never on two: of 769 hit siphons over
  // seven live recordings 679 respond, 621 a tick after the splat and 58 on the splat's own tick
  // (the ones where two attacks resolve in that tick), and the two events are on one tick 679
  // times out of 679.
  const { room, runLater, calls } = wardensFixture(t, { room: 'WARDENS_P3' });
  room.phase = 2;
  room.warden = wardensNpc({ id: 11762, x: 3934, y: 5152 });
  room.skullAttack = true;
  room.spawnSiphons([[3933, 5162], [3936, 5160]].map(([x, y]) => wardensPoint(x, y)));
  const siphon = room.siphons[0];
  siphon.__toaRoom = room;
  runLater();
  const beforeDeath = calls.find(({ name }) => name === 'onNpcBeforeDeath').args[0];
  // The hit lands: the engine floors the siphon's hitpoints and fires the hook.
  const event = { npc: siphon, preventDeath: false, animateAtOnce: false };
  siphon.setHitpoints(0);
  beforeDeath(event);
  assert.equal(event.preventDeath, true, 'a siphon is kept standing at 0 hitpoints, not killed');
  assert.equal(siphon.hitpoints, 1, 'held on its one hitpoint, as live holds it');
  assert.deepEqual(siphon.faced, [[3933, 5163]], 'the hit tick itself still faces north, as live’s does');
  assert.deepEqual(siphon.transforms, [], 'and the siphon is still blue on the hit tick');
  runLater();
  assert.deepEqual(siphon.faced.at(-1), [3933, 5161], 'one tick on, it faces the tile south of itself');
  assert.deepEqual(siphon.transforms, [11773], 'and goes red on that same tick, not a tick later');
});

test('each pyramid’s lights go out with a sound of its own, at live’s offsets', (t) => {
  const { room, queue, areaSounds, animations, objects } = wardensFixture(t);
  room.trapsLive = { elidinis: false, tumeken: false };
  room.sendTraps('elidinis');
  assert.deepEqual(queue.map((entry) => entry.ticks), [3, 4, 7, 11, 12],
    'pieces +3, their loaded forms +1 later, the strike +4, the leave with its sound +8, the tiles cleared +9');
  for (const entry of queue.splice(0)) entry.action();
  assert.equal(objects[0].id, 45748, 'the pieces land first');
  assert.equal(objects[29].id, 45748, 'all thirty of them');
  assert.equal(objects[30].id, 45750, 'and their loaded forms a tick later');
  assert.equal(animations[0].animation, 9524, 'the strike is loc +4');
  const despawn = areaSounds().filter(([, id]) => id === 6077).map(([, , , , , , , range]) => range);
  assert.equal(despawn.length, 30, 'live sends magic_ceiling_lights_despawn once per pyramid: 62 over two');
  assert.deepEqual([...new Set(despawn)], [2], 'at range 2, the range every one of them carries');
});

test('the last phase’s rows fall at +6 and every 18, are heard, and the strong winds go out at the row -2, +4 and +10', (t) => {
  const { room, areaSounds, players, runLater, queue } = wardensFixture(t, { room: 'WARDENS_P3' });
  room.phase = 3;
  room.warden = wardensNpc({ id: 11762, x: 3934, y: 5152, hitpoints: 40 });
  room.floorTicks = 6;
  room.floorIndex = 0;
  const starts = [];
  const synth = (id) => players[0].sent.filter(([key, sound]) => key === 'sendSound' && sound === id).length;
  const firstWind = [];
  const laterTicks = [];
  for (let tick = 0; tick < 60; tick++) {
    const before = room.floorIndex;
    const winds = synth(6160);
    const queued = queue.length;
    room.tickCollapse();
    if (synth(6160) > winds) firstWind.push(tick);
    if (room.floorIndex !== before) {
      starts.push(tick);
      laterTicks.push(queue.slice(queued).map((entry) => entry.ticks));
    }
  }
  assert.equal(starts[0] + 1, 6, 'the first row lands 6 ticks after the enrage animation: 41 of 41 in the corpus');
  assert.equal(starts[1] - starts[0], 18, 'and the next 18 later: 37 of 39 gaps');
  const swoosh = areaSounds().filter(([, id]) => [6247, 6153, 6124, 6219].includes(id))
    .map(([, id, , , , , delay, range]) => [id, delay, range]);
  assert.deepEqual(swoosh.slice(0, 4), [[6247, 0, 9], [6153, 30, 9], [6124, 60, 9], [6219, 90, 9]],
    'one swoosh on each tick of a row’s four-tick fall, at range 9');
  // Live: wind 1 at the row - 2, wind 2 at +4, wind 3 at +10 (3226, 3232 and 3238 for the row at 3228), as
  // `synth_sound`s with no position, so none of them is an area sound.
  assert.deepEqual(firstWind, starts.map((tick) => tick - 2), 'the first wind two ticks before every row');
  assert.ok(laterTicks.every((ticks) => ticks.includes(4) && ticks.includes(10)), 'the other two at +4 and +10');
  assert.equal(areaSounds().filter(([, id]) => [6160, 6216, 6107].includes(id)).length, 0, 'and none is positioned');
  runLater();
  assert.equal(synth(6216), starts.length, 'the second wind under every row');
  assert.equal(synth(6107), starts.length, 'and the third');
});

test('the floor’s table is live’s rows and columns, a guard on data nothing here changes', () => {
  const Data = require('../plugins/minigames/toa/WardensData.TombsOfAmascut');
  const tilesOf = (group) => group.map(([, , , x, y]) => [x, y]);
  const rows = [];
  for (let index = 0; index < Data.FLOOR_COLLAPSE.length; index += 4) {
    const group = Data.FLOOR_COLLAPSE.slice(index, index + 4).flatMap(tilesOf);
    rows.push({ y: 5165 - index / 4, columns: new Set(group.filter(([, y]) => y === 5165 - index / 4).map(([x]) => x)) });
  }
  assert.deepEqual(rows.map((row) => row.y), [5165, 5164, 5163, 5162, 5161, 5160, 5159, 5158],
    'rows descend y 5165 to 5158 and never in any other order, as 41 of 41 live fights do');
  assert.deepEqual([...rows[0].columns].sort((a, b) => a - b),
    [3926, 3927, 3928, 3929, 3930, 3931, 3932, 3933, 3934, 3935, 3936, 3937, 3938, 3939, 3940, 3941, 3942, 3943, 3944, 3945, 3946],
    'the first row is the same 21 columns live sends, x 3926 to 3946');
  assert.ok(Data.FLOOR_COLLAPSE.length / 4 >= 4, 'and the table stops when the fight does: how many rows is fight length');
  // The failed set's wave is a fan of 147 tiles, one run a row, less the set's own siphons.
  assert.equal(Data.SHOCKWAVE_ROWS.reduce((sum, [, from, to]) => sum + to - from + 1, 0), 147);
  assert.deepEqual(Data.SHOCKWAVE_ROWS.map(([y]) => y), [5157, 5158, 5159, 5160, 5161, 5162, 5163, 5164, 5165]);
});

test('the enrage shows Amascut and the kill is heard a tick after the killing hit, with her despawn 22 ticks after that', (t) => {
  const { room, players, areaSounds, runLater, queue } = wardensFixture(t, { room: 'WARDENS_P3' });
  room.phase = 2;
  room.warden = wardensNpc({ id: 11762, x: 3934, y: 5152, hitpoints: 40 });
  room.warden.setMaxHitpoints(1000);
  room.amascut = wardensNpc({ id: 11767, x: 3932, y: 5127 });
  room.phantoms = [];
  room.siphons = [];
  room.startLastPhase();
  assert.equal(room.phase, 3, 'the last phase starts at 5%');
  assert.deepEqual(room.amascut.graphics.map(({ id, delay }) => [id, delay]), [[2231, 1]],
    'its enraged form 2231 goes out with the animation at delay 1, as live sends both (3222)');
  room.warden.setHitpoints(0);
  players[0].sent.length = 0;
  room.onComplete();
  // All three of the kill's sounds are `synth_sound` on live, so they carry no tile at all.
  const synth = (id) => players[0].sent.filter(([key, sound]) => key === 'sendSound' && sound === id);
  // Live (3297 the killing splat): full_wind1 and full_wind2 (delay 330) at 3298, then at 3320 Amascut's exit 9719
  // with the glow 2232 and amascut_despawn_03 (6051), the last two at delay 30.
  assert.equal(synth(6143).length + synth(6044).length, 0, 'nothing on the killing tick itself');
  const entry = (ticks) => queue.find((queued) => queued.ticks === ticks);
  assert.ok(entry(1), 'the winds are queued a tick on');
  assert.ok(entry(23), 'and her exit 22 ticks after the winds (3298 -> 3320)');
  entry(1).action();
  assert.equal(synth(6143).length, 1, 'full_wind1 carries the kill');
  assert.deepEqual(synth(6044).map(([, , , delay]) => delay), [330], 'full_wind2 at delay 330');
  assert.deepEqual(areaSounds().filter(([, id]) => [6143, 6044].includes(id)), [], 'and neither is positioned');
  assert.equal(room.amascut.graphics.some(({ id }) => id === 2232), false, 'her exit has not started');
  entry(23).action();
  assert.equal(synth(6051).length, 1, 'amascut_despawn_03, unpositioned too');
  assert.deepEqual(synth(6051).map(([, , , delay]) => delay), [30], 'at delay 30');
  assert.deepEqual(room.amascut.graphics.filter(({ id }) => id === 2232).map(({ delay }) => delay), [30],
    'with the glow on her, also at delay 30');
});

test('Zebak’s Phantom is heard and his split drawn in the air; Ba-Ba’s boulders are heard and hit at +6', (t) => {
  const { room, players, graphics, areaSounds, queue, spawns } = wardensFixture(t, { room: 'WARDENS_P3' });
  const { NpcIdentifiers: Ids } = require('../dist/plugins/PluginManager').PluginManager.getCoreApi();
  room.phase = 2;
  const zebak = wardensNpc({ id: Ids.ZEBAKS_PHANTOM, x: 3943, y: 5153 });
  const phantom = { npc: zebak, id: Ids.ZEBAKS_PHANTOM, speeds: [8, 5], ticks: 8, magic: true, akkhaAttacks: 0, zebakLevelled: false };
  room.zebakAttack(phantom);
  // The break is live's own helper NPC, four ticks in, with the split on it: 457 of 473 attacks
  // over six recordings, and never a graphic on the tile - a tile spotanim carries its height in
  // one byte, so 535 goes out as 23 there, which is what this room used to send.
  assert.deepEqual(graphics, [], 'nothing is drawn on the floor');
  const attackSounds = players[0].sent.filter(([key]) => key === 'sendSound').map(([, id, , delay]) => [id, delay]);
  assert.deepEqual(attackSounds, [[phantom.magic ? 5823 : 5819, 0], [phantom.magic ? 5878 : 5896, 120]],
    'the volley and the redirected jug or projectile at 120 cycles, heard as he throws: 47 of 47 attacks');
  assert.deepEqual(queue.map((entry) => entry.ticks), [4, 8], 'the break at attack + 4, the damage at + 8');
  const spawned = spawns.length;
  queue.shift().action();
  const helper = spawns.at(-1);
  assert.equal(spawns.length, spawned + 1);
  assert.equal(helper.id, 11744, 'live adds its own 11744 helper at attack + 4');
  assert.deepEqual(helper.graphics, [{ id: phantom.magic ? 2186 : 2185, height: 535, delay: 0 }],
    'zebak_mage_split / zebak_ranged_split on it at height 535, in the air where the fragments leave');
  assert.deepEqual(players[0].sent.filter(([key]) => key === 'sendSound').map(([, id, , delay]) => [id, delay]).at(-1),
    [5884, 90], 'and the impact is heard with it, 90 cycles on: live sends it at attack + 4 in 456 of 473');
  assert.deepEqual(areaSounds().filter(([, id]) => [5823, 5819, 5878, 5896, 5884].includes(id)), [],
    'none of the five carries a tile');
  assert.deepEqual(queue.map((entry) => entry.ticks), [8, 3], 'the helper leaves 3 ticks on, and the damage at + 8');

  const baba = wardensNpc({ id: Ids.BA_BAS_PHANTOM, x: 3943, y: 5153 });
  for (const player of players) player.sent.length = 0;
  queue.length = 0;
  room.babaAttack({ npc: baba, id: Ids.BA_BAS_PHANTOM, speeds: [8, 5], ticks: 8, magic: false, akkhaAttacks: 0, zebakLevelled: false });
  assert.deepEqual(players[0].sent.filter(([key]) => key === 'sendSound').map(([, id, , delay]) => [id, delay]),
    [[5949, 0], [6014, 150]], 'the rocks leaving at the animation, the impact 150 cycles behind it, both unpositioned');
  assert.deepEqual(areaSounds().filter(([, id]) => [5949, 6014].includes(id)), [],
    'neither carries a tile: live sends both as synth sounds');
  assert.deepEqual(queue.map((entry) => entry.ticks), [6],
    'and the damage at anim + 6: 56 of 67 boulders hit there against 13 at +4');
});

test('Elidinis’ Warden throws from any distance and is not walked by its combat method', (t) => {
  const { room, combatMethods } = wardensFixture(t, { at: [3805, 5157] });
  const { NpcIdentifiers: Ids } = require('../dist/plugins/PluginManager').PluginManager.getCoreApi();
  room.phase = 1;
  room.movingKey = 'elidinis';
  room.movingCanAttack = true;
  room.realHp = 1;
  room.realTotal = 1;
  room.canDoSpecial = false;
  room.moving = wardensNpc({ id: Ids.ELIDINIS_WARDEN_3, x: 3797, y: 5152 });
  const far = wardensPlayer('far', 3814, 5157);
  room.challengePlayers = () => [far];
  room.movingAttack(far);
  assert.equal(room.moving.animations.length, 1, 'thrown from 13 tiles off the footprint, as live does from 12');
  const method = new combatMethods[1]();
  assert.ok(method.attackDistance() >= 40, 'in reach anywhere in the arena');
  assert.equal(method.canAttackInPlace(), true);
});

test('the P2 → P3 revive keeps live’s 120-cycle delay on the animation and its graphic', (t) => {
  const { room } = wardensFixture(t);
  room.phase = 1;
  room.down = true;
  room.elidinisStart = true;
  room.moving = wardensNpc({ id: 11753 });
  room.wardens = {
    tumeken: { key: 'tumeken', npc: wardensNpc({ id: 11755, x: 3820, y: 5152 }), legs: true, stage: -1, percent: 0, pause: 0 },
    elidinis: { key: 'elidinis', npc: null, legs: false },
  };
  room.obelisk = wardensNpc({ id: 11751 });
  room.killMovingWarden();
  const revived = room.wardens.tumeken.npc;
  assert.deepEqual(revived.animations.map(({ id, delay }) => [id, delay]), [[9664, 120]],
    'npc_wardens_revived with live’s 120-cycle delay');
  assert.deepEqual(revived.graphics.map(({ id, delay }) => [id, delay]), [[2218, 120]],
    'and wakeup02 with it: the capture missed them on the view distance, not on the send');
});

test('the slam speed is live’s per invocation, and Overclocked alone is the Wiki’s 5 with nothing to check it against', (t) => {
  const speeds = {};
  for (const [key, invocations] of Object.entries({
    NONE: [], OVERCLOCKED: ['OVERCLOCKED'], OVERCLOCKED_2: ['OVERCLOCKED', 'OVERCLOCKED_2'], INSANITY: ['INSANITY'],
  })) {
    const { room } = wardensFixture(t, { room: 'WARDENS_P3', invocations });
    room.build();
    speeds[key] = room.attackSpeed;
  }
  assert.deepEqual(speeds, { NONE: 7, OVERCLOCKED: 5, OVERCLOCKED_2: 4, INSANITY: 3 });
  // Overclocked 2 measures 4 on live (10 slams of 10) and the Wiki agrees; nothing has Overclocked without it,
  // so its 5 is the Wiki's alone (the invocation table: one tick faster, 5 ticks per slam).
});

/**
 * Runs the room until its next slam and answers how many ticks after the arming one it came. The
 * first `tick` is the arming tick's own turn, which the server runs after its tasks: that is the
 * tick the countdown loses, and the reason each arm above carries one more than live's number.
 */
function wardensCountToSlam(room) {
  let ticks = -1;
  while (room.floorRotation === 0 && ticks < 40) {
    room.tick();
    ticks += 1;
  }
  return ticks;
}

test('the first slam after a set comes nine ticks on, at live’s +9 and not +8', (t) => {
  // A failed set: the last siphon is left standing and the wave fires (the release 9681).
  const failed = wardensFixture(t, { room: 'WARDENS_P3' });
  failed.room.phase = 2;
  failed.room.attackSpeed = 7;
  failed.room.nextThreshold = 4;
  failed.room.floorRotation = 0;
  failed.room.phantoms = [];
  failed.room.warden = wardensNpc({ id: 11762, x: 3934, y: 5152, hitpoints: 900 });
  failed.room.warden.max = 1000;
  failed.room.skullAttack = true;
  failed.room.spawnSiphons([[3933, 5162], [3936, 5160]].map(([x, y]) => wardensPoint(x, y)));
  failed.room.siphons[1].__toaSiphon.spent = true;
  failed.room.skullExpiry = failed.clock.cycle;
  failed.queue.length = 0;
  failed.room.skullsFailed();
  const releaseArm = failed.queue.find(({ ticks }) => ticks === 4);
  releaseArm.action();
  // The task manager ran it in this cycle, and the room's own turn takes a tick off afterwards.
  assert.equal(releaseArm.ticks + wardensCountToSlam(failed.room), 9,
    'live: release 9681 to the first slam +9 in 4 of 4, and 6 of 6 in the public archive');

  // A destroyed set: the stagger 9680 comes two ticks after the last siphon breaks.
  const destroyed = wardensFixture(t, { room: 'WARDENS_P3' });
  destroyed.room.phase = 2;
  destroyed.room.attackSpeed = 7;
  destroyed.room.nextThreshold = 4;
  destroyed.room.floorRotation = 0;
  destroyed.room.phantoms = [];
  destroyed.room.warden = wardensNpc({ id: 11762, x: 3934, y: 5152, hitpoints: 900 });
  destroyed.room.warden.max = 1000;
  destroyed.room.skullAttack = true;
  destroyed.room.spawnSiphons([[3933, 5162], [3936, 5160]].map(([x, y]) => wardensPoint(x, y)));
  destroyed.queue.length = 0;
  destroyed.room.siphonBroken(destroyed.room.siphons[0]);
  destroyed.room.siphonBroken(destroyed.room.siphons[1]);
  // Two ticks on: the hit siphons' bars go, and the Warden staggers.
  for (const entry of destroyed.queue.filter(({ ticks }) => ticks === 2)) entry.action();
  assert.equal(wardensCountToSlam(destroyed.room), 9,
    'live: stagger 9680 to the first slam +9 in 133 of 133 over 18 recordings');

  // And the phase's own first slam, which is where the phase-two handover's 12 ticks land on 21.
  const phase = wardensFixture(t, { room: 'WARDENS_P3' });
  phase.room.build();
  phase.room.nextThreshold = 4;
  phase.room.phantoms = [];
  phase.room.warden = wardensNpc({ id: 11762, x: 3934, y: 5152, hitpoints: 900 });
  phase.room.warden.max = 1000;
  assert.equal(wardensCountToSlam(phase.room), 9,
    'the room is built and prepared in one cycle and takes its first turn in it: +9, so +21 from the kill');
});

test('the skulls are sent on the slam cycle, one tick before the next slam', (t) => {
  for (const speed of [7, 5, 4]) {
    const { room, queue } = wardensFixture(t, { room: 'WARDENS_P3' });
    room.phase = 2;
    room.attackSpeed = speed;
    room.floorRotation = 0;
    room.skullAttack = false;
    room.nextThreshold = 0;
    room.phantoms = [];
    room.siphons = [];
    room.warden = wardensNpc({ id: 11762, x: 3934, y: 5152, hitpoints: 1000 });
    room.warden.max = 1000;
    room.attackTicks = speed + 1;
    // The room's own cycle: it slams, then the players bring it under 80% a tick later.
    assert.equal(wardensCountToSlam(room), speed, 'the slam of the phase, seven ticks at the normal speed');
    queue.length = 0;
    room.warden.setHitpoints(790);
    room.tick();
    const send = queue.find(({ ticks }) => ticks !== undefined);
    assert.equal(1 + send.ticks, speed - 1,
      `the crossing is one tick after the slam, so the send lands at the interval less one: ${speed - 1}`);
    // Nothing is sent on the crossing itself: live waits for the slam cycle.
    assert.equal(room.skullAttack, false, 'the skulls have not gone out yet');
    for (let tick = 1; tick < send.ticks; tick += 1) room.tick();
    assert.equal(room.floorRotation, 1, 'and no slam took the send’s tick');
    send.action();
    assert.equal(room.skullAttack, true, 'the skulls go out a tick before the slam would have');
    const countdown = room.attackTicks;
    room.tick();
    assert.equal(room.attackTicks, countdown, 'and the slam that would have followed does not come');
    assert.equal(room.floorRotation, 0, 'the skulls’ own fight takes the floor’s next rotation with them');
  }
});

test('a shield form’s HUD is drawn blue and carries the shield already gone', (t) => {
  let hud = () => {};
  const { room, players: [player] } = wardensFixture(t, { emits: (name, event) => hud(name, event) });
  const handlers = new Map();
  require('../plugins/interface/BossHud.plugin').register({
    core: require('../dist/plugins/PluginManager').PluginManager.getCoreApi(),
    onCustomEvent: (name, handler) => handlers.set(name, handler),
    onPlayerLogout() {},
  });
  hud = (name, event) => handlers.get(name)?.(event);

  room.moving = wardensNpc({ id: 11753, x: 3797, y: 5152, hitpoints: 332 });
  room.moving.max = 340;
  room.forms = { magic: 11753, ranged: 11754 };
  room.down = false;
  room.openBossHud(room.moving);
  const colours = () => player.sent.filter(([key]) => key === 'sendInterfaceColour').map(([, child, colour]) => [child, colour]);
  assert.deepEqual(colours(), [[(303 << 16) | 14, 5280], [(303 << 16) | 15, 21088], [(303 << 16) | 16, 28480]],
    'live draws a shield form’s bar blue: 303:14/15/16 are 5280/21088/28480 in 3 of 3 shield episodes');
  const varbits = () => player.sent.filter(([key]) => key === 'sendVarbit').map(([, id, value]) => [id, value]);
  assert.deepEqual(varbits().filter(([id]) => id === 6099 || id === 6100), [[6099, 8], [6100, 340]],
    'and it carries 340 minus the shield standing — 8 left reads 8 of that subtraction’s low end');
  // The value follows the shield down: with the shield gone the bar is full. The raid updates the HUD
  // every tick, after the room's own turn.
  room.moving.setHitpoints(0);
  player.sent.length = 0;
  room.updateBossHud();
  assert.deepEqual(varbits().filter(([id]) => id === 6099), [[6099, 340]],
    'at 0 shield left the HUD carries 340, as live’s 2567 does');
  // The exposed Warden takes the HUD's own colours back.
  room.down = true;
  player.sent.length = 0;
  room.openBossHud(room.moving);
  assert.deepEqual(colours(), [[(303 << 16) | 14, 25600], [(303 << 16) | 15, 576], [(303 << 16) | 16, 800]],
    'the exposed form and Tumeken use the default 25600/576/800');
});

test('the room’s NPCs carry live’s own overhead bars, and phase one’s charge drives one', (t) => {
  const { room, Shared } = wardensFixture(t);
  const bars = Shared.HEALTH_BAR;
  room.build();
  assert.deepEqual(room.obelisk.bar, { id: 20, width: 120 }, 'bar 20 on the obelisk, 55 sends in one kill');
  assert.deepEqual(room.wardens.elidinis.npc.bar, { id: 36, width: 100 }, 'bar 36 on the phase-one wardens');
  assert.deepEqual(room.wardens.tumeken.npc.bar, { id: 36, width: 100 });
  room.addCharge(room.wardens.elidinis, 25);
  assert.equal(room.wardens.elidinis.npc.getHitpoints(), 25, 'the charge is what its bar carries');
  assert.equal(room.wardens.elidinis.npc.getMaxHitpoints(), 100, 'out of the bar’s own 100');
  assert.equal(room.wardens.elidinis.npc.barShown, 1, 'and it is re-sent as the charge moves, as live does');

  const final = wardensFixture(t, { room: 'WARDENS_P3' });
  final.room.prepare({ startCycle: 0, wardenId: Shared.core().NpcIdentifiers.TUMEKENS_WARDEN_7, diedBefore: new Set() });
  assert.deepEqual(final.room.warden.bar, { id: 21, width: 140 }, 'bar 21 on the final Warden, 163 sends');
  assert.deepEqual(bars.WARDENS_EXPOSED, { id: 21, width: 140 });
});

test('the room is silent until the challenge and plays toa_boss_wardens from it', (t) => {
  const { room, Shared, State } = wardensFixture(t);
  const Music = Shared.core().Music;
  assert.equal(Music.SILENCE_TRACK, 147);
  room.stage = State.STAGE.IDLE;
  // The area asks the player's room once a tick; a room's track replaces the arena's map music, and
  // the Wardens' arena is mapped to the boss track - so the silence has to be named, not left over.
  assert.equal(room.getMusicTrack(), Music.SILENCE_TRACK,
    'silence (147) while the room is idle: live sends it 0-2 ticks after the rebuild');
  room.stage = State.STAGE.STARTED;
  assert.equal(room.getMusicTrack(), 735,
    'toa_boss_wardens from the challenge, sent a tick after "Challenge started" as the other rooms’ are');
  const final = wardensFixture(t, { room: 'WARDENS_P3' });
  final.room.prepare({ startCycle: 0, wardenId: final.Shared.core().NpcIdentifiers.TUMEKENS_WARDEN_7, diedBefore: new Set() });
  assert.equal(final.room.getMusicTrack(), 735, 'and the phase three room, which is always in its challenge');
});

test('the core shows no overhead bar, and every other NPC keeps live’s', (t) => {
  const { room, spawns, Shared } = wardensFixture(t);
  const Ids = Shared.core().NpcIdentifiers;
  room.phase = 1;
  room.down = true;
  room.realTotal = 6080;
  room.realHp = 6080;
  room.forms = { magic: Ids.ELIDINIS_WARDEN_3, ranged: Ids.ELIDINIS_WARDEN_4, down: Ids.ELIDINIS_WARDEN_5, core: Ids.COL_00FFFF_CORE_COL };
  room.moving = wardensNpc({ id: 11755, x: 3797, y: 5152, hitpoints: 6080 });
  room.spawnCore(wardensPoint(3800, 5155));
  assert.equal(room.core.isHealthBarVisible(), false,
    'the core shows no bar at all: none of its 22 live hits sends one');
  const coreNpc = spawns.at(-1);
  assert.equal(coreNpc.isHealthBarVisible(), false);
  // The room's other NPCs are untouched: they carry live's ids and keep their bars.
  assert.equal(room.moving.isHealthBarVisible(), true);
});
})();

test('a league unique at raid level 500+ gives every raider one of their own', () => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const Rewards = require('../plugins/minigames/toa/Loot.TombsOfAmascut');
  const core = PluginManager.getCoreApi();
  require('../plugins/modes/league/Common.LeagueMode').init({ core, getPluginConfig: (key, fallback) => fallback, emitCustomEvent: () => {} });
  const handlers = [];
  const api = { core, onCustomEvent: (name, handler) => handlers.push([name, handler]) };
  require('../plugins/modes/league/Passives.LeagueMode')(new Proxy(api, { get: (target, key) => target[key] ?? (() => {}) }));
  Shared.bind({ core, emitCustomEvent: (name, event) => handlers.filter(([key]) => key === name).forEach(([, handler]) => handler(event)) });
  const sealed = (type, raidLevel) => {
    const players = [0, 1, 2].map(() => {
      const attributes = new Map([['league:type', type]]);
      const empty = { contains: () => false, getAmount: () => 0 };
      return {
        getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
        getProfile: () => 'league', getInventory: () => empty, getEquipment: () => empty, getBank: () => empty, getBanks: () => [],
      };
    });
    Rewards.rollRaidLoot({
      players, raidLevel, totalDeaths: 1, lootPoints: () => 0, settings: { isActive: () => false },
      forcedLoot: { player: players[0], unique: I.OSMUMTENS_FANG },
    });
    const uniques = new Set(Rewards.uniqueTable(I, raidLevel).map((entry) => entry.id));
    assert.equal(players.filter((player) => Rewards.sealedUnique(player) !== -1).length, 1, 'only the finder’s is sealed');
    return players.filter((player) => Rewards.sealedUnique(player) !== -1
      || Rewards.lootOf(player).some((entry) => uniques.has(entry.id))).length;
  };
  assert.equal(sealed(5, 500), 3);
  assert.equal(sealed(6, 540), 3);
  assert.equal(sealed(5, 495), 1);
  assert.equal(sealed(4, 500), 1);
});
