// Run after `yarn build`: node --test tests/pet-clan-broadcast.test.cjs
// A dropped pet's clan line against the real Pets and CollectionLog plugins on one event bus (#8557): the kill
// count the line carries includes the kill that dropped the pet, which CollectionLog counts in a microtask.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const ready = CachePipeline.initialize(path.resolve(__dirname, ".."));

const { Sounds } = require("../dist/game/Sounds");
Sounds.sendSound = () => {};
const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
const { NpcIdentifiers } = require("../dist/util/NpcIdentifiers");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Animation } = require("../dist/game/model/Animation");
const { Location } = require("../dist/game/model/Location");
const { Task } = require("../dist/game/task/Task");

const HELLPUPPY = 13247;

const handlers = new Map();
const emit = (name, request) => (handlers.get(name) ?? []).forEach((handler) => handler(request));
const api = new Proxy({
  onCustomEvent: (name, handler) => handlers.set(name, [...(handlers.get(name) ?? []), handler]),
  emitCustomEvent: emit,
  getTaskManager: () => ({ submit: () => {} }),
  getWorld: () => ({ getProcessCycle: () => 0, getNpcs: () => ({ add: () => false, get: () => null, addQueue: [], removeQueue: [], [Symbol.iterator]: function* () {} }) }),
  getRegionManager: () => ({ blocked: () => true }),
  getItemOnGroundManager: () => ({ registerNonGlobal() {}, registerLocation() {} }),
  sendMultiChatboxPrompt: () => true,
  core: {
    Task,
    World: { getProcessCycle: () => 0 },
    CacheDefinitions,
    Sound: require("../dist/game/Sound").Sound,
    Sounds,
    PlayerRights: require("../dist/game/model/rights/PlayerRights").PlayerRights,
    ItemIdentifiers,
    NpcIdentifiers,
    ItemDefinition,
    Animation,
    PlayerDialogue: class { constructor(index, text, head) { Object.assign(this, { index, text, head }); } },
    DialogueChainBuilder: class { add(entry) { this.entry = entry; return this; } },
    CountdownTask: class { constructor(key, ticks, onComplete) { Object.assign(this, { ticks, onComplete }); } },
    TaskManager: { submit() {}, cancelTasks() {} },
  },
}, { get: (target, key) => target[key] ?? (() => {}) });

// The order the server registers them in does not matter to the line, but CollectionLog first is the order that
// queues its kill-counting microtask before the pet's handlers run, the case the clan line has to wait out.
require("../plugins/achievements/CollectionLog.plugin").register(api);
require("../plugins/npcs/Pets.plugin").register(api);

const Core = require("../plugins/interface/clans/Core.Clans");
const Broadcasts = require("../plugins/interface/clans/Broadcasts.Clans");
const member = { notices: [] };
// The clan itself is the clans test's; here only the channel's edge: one clan, one listener at rank 0.
const clan = { permissions: {}, values: {} };
Core.clanOf = () => clan;
Core.permissionRank = () => 0;
Core.settingValue = () => 0;
Core.channelFor = () => ({ users: [{ guest: false, rank: 0, player: member }] });
Core.sendNotice = (player, text) => player.notices.push(text);
Broadcasts.init(api.core, emit);
api.onCustomEvent("pets:obtained", Broadcasts.petObtained);
api.onCustomEvent("collection-log:new-item", Broadcasts.collectionLog);

before(() => ready);

/** A player whose follower is already out, so the pet lands in the backpack. */
function createPlayer(name) {
  const attributes = new Map([["pets:current", { isRegistered: () => true, getId: () => -1 }]]);
  const inventory = [];
  const messages = [];
  return {
    messages,
    inventory,
    getUsername: () => name,
    getDisplayName: () => name,
    getIndex: () => 1,
    isPlayerBot: () => false,
    isRegistered: () => true,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getSkillManager: () => ({ getMaxLevel: () => 99, getExperience: () => 13034431 }),
    getInventory: () => ({
      isFull: () => inventory.length >= 28,
      getFreeSlots: () => 28 - inventory.length,
      adds: (itemId) => inventory.push(itemId),
      contains: (itemId) => inventory.includes(itemId),
      get: () => null,
    }),
    getPacketSender: () => ({ sendConfig() {}, sendVarbit() {}, sendSoundEffect() {}, sendInterfaceScript() {}, isSubInterfaceOpen: () => false }),
    getLocation: () => new Location(0, 0, 0),
    sendMessage: (message) => messages.push(message),
  };
}

const cerberus = { getDefinition: () => ({ getName: () => "Cerberus" }), getAttribute: () => undefined };
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function kill(player, drops) {
  emit("npc-drops:roll", { player, npc: cerberus, drops });
  await settle();
}

test("a pet dropped on the third kill is told at 3 kills, counting that kill", async () => {
  const player = createPlayer("Tester");
  await kill(player, []);
  await kill(player, []);
  member.notices.length = 0;
  await kill(player, [{ id: HELLPUPPY, amount: 1 }]);
  assert.ok(player.inventory.includes(HELLPUPPY), player.messages.join(" | "));
  assert.deepEqual(member.notices, [
    "Tester received a new collection log item: Hellpuppy",
    "Tester has a funny feeling like they're being followed: Hellpuppy at 3 kills.",
  ]);
  const count = { player, category: "Cerberus", count: 0 };
  emit("collection-log:kill-count", count);
  assert.equal(count.count, 3);
});

test("a pet on the first kill is told at 1 kills, not without a count", async () => {
  const player = createPlayer("Lucky");
  member.notices.length = 0;
  await kill(player, [{ id: HELLPUPPY, amount: 1 }]);
  assert.equal(member.notices.at(-1), "Lucky has a funny feeling like they're being followed: Hellpuppy at 1 kills.");
});

test("a pet the player already owns is not told", async () => {
  const player = createPlayer("Owner");
  await kill(player, [{ id: HELLPUPPY, amount: 1 }]);
  member.notices.length = 0;
  await kill(player, [{ id: HELLPUPPY, amount: 1 }]);
  assert.deepEqual(member.notices, []);
  assert.ok(player.messages.includes("<col=ef1020>You have a funny feeling like you would have been followed...</col>"));
});
