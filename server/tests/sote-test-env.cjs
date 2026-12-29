// Minimal stand-in api/core/hooks to run SongOfTheElves.Quest.js logic without the built server.
// Used by the two Song of the Elves regression tests; in the repo they only need node:test.
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

function idProxy() {
  const seen = new Map();
  let next = 10000;
  return new Proxy({}, { get: (_t, key) => {
    if (typeof key !== "string") return undefined;
    if (!seen.has(key)) seen.set(key, next++);
    return seen.get(key);
  } });
}

class Location {
  constructor(x, y, z = 0) { this.x = x; this.y = y; this.z = z; }
  getX() { return this.x; } getY() { return this.y; } getZ() { return this.z; }
  equals(other) { return !!other && other.x === this.x && other.y === this.y && other.z === this.z; }
}
class Boundary { constructor(x1, x2, y1, y2, z = 0) { this.x1 = x1; this.x2 = x2; this.y1 = y1; this.y2 = y2; this.z = z; } }
class Area { constructor(boundaries = []) { this.boundaries = boundaries; } isDestroyed() { return false; } }
class PrivateArea extends Area {
  constructor(boundaries = []) { super(boundaries); }
  enter(mobile) { mobile?.setArea?.(this); }
  leave(mobile) { mobile?.setArea?.(null); }
  postLeave() {}
  isMulti() { return true; }
}
class GameObject {}
class HitDamage { constructor() {} }
class HitMask {}
class Equipment {}

function fakeCore() {
  const ItemIdentifiers = idProxy(), NpcIdentifiers = idProxy(), ObjectIdentifiers = idProxy();
  const Skill = idProxy();
  return {
    Area, Boundary, Equipment, GameObject, HitDamage, HitMask, ItemIdentifiers, Location,
    NpcIdentifiers, ObjectIdentifiers, PrivateArea, Skill,
    TemplatedInstanceArea: class { constructor() {} copySquare() {} tile() { return new Location(0, 0, 0); } },
    Animation: class { constructor(id) { this.id = id; } getId() { return this.id; } },
    TaskManager: { submit() {} },
    CountdownTask: class { constructor() {} },
    ObjectManager: { register() {}, deregister() {} },
    World: { getProcessCycle: () => 0 },
    CacheDefinitions: { getObject: () => ({ transforms: [] }) },
  };
}

function loadPlugin() {
  const calls = [];
  const handlers = {
    custom: new Map(), variant: [], condition: [], npcInteractions: new Map(),
    area: [], playerLogin: [], playerLogout: [], playerProcess: [], objects: [],
  };
  const quests = [];
  const runtime = {
    registerQuest(_api, def) {
      const stageKey = `quest.${def.key}.stage`;
      const quest = {
        ...def,
        varbitValue(stage, player) { return def.varbitValue ? def.varbitValue(stage, player) | 0 : stage | 0; },
        getStage(player) { const value = Number(player.getAttribute(stageKey)); return Number.isFinite(value) ? value | 0 : 0; },
        setStage(player, value) {
          const previous = quest.getStage(player);
          player.setAttribute(stageKey, value | 0);
          if (def.varbitId !== undefined) player.getPacketSender().sendVarbit(def.varbitId, quest.varbitValue(value | 0, player));
          _api.emitCustomEvent?.("quest:stage-changed", { player, key: def.key, quest, previous, stage: value | 0 });
        },
        isStarted(player) { return quest.getStage(player) >= (def.startedValue ?? 1); },
        isComplete(player) { return quest.getStage(player) >= (def.completionValue ?? 2); },
        complete(player) { quest.setStage(player, def.completionValue ?? 2); return true; },
      };
      quests.push(quest);
      return quest;
    },
    loadTranscripts() { return { "Song of the Elves": { variants: { "the-war-s-end-arianwyn-atones": [] } } }; },
    startTranscript(...args) { calls.push(args); return true; },
  };
  const proxied = new Proxy({}, { get: (_t, key) => (key === "then" ? undefined : () => proxied) });
  const stub = (request) => {
    if (request.endsWith("QuestRuntime")) return runtime;
    if (request.endsWith("StoryVarbits.SongOfTheElves")) return { send() {} };
    if (request.endsWith("items/Hammers")) return { hammerIds: [], holdsHammer: () => false };
    if (request.endsWith("items/Saws")) return proxied;
    if (request.endsWith("LastClick")) return { talkMaySetOff: () => false };
    if (request.endsWith("Mining.plugin.js")) return { findBestPickaxe: () => null };
    if (request.endsWith("Woodcutting.plugin.js")) return { findBestUsableAxe: () => null };
    if (request.endsWith("Library.SongOfTheElves")) return () => proxied;
    if (request.endsWith("HerbPatch.SongOfTheElves")) return () => proxied;
    if (request.endsWith("InversionPotion.SongOfTheElves")) return () => proxied;
    if (request.endsWith("Retrieval.SongOfTheElves")) return () => proxied;
    return null;
  };
  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    const replacement = stub(request);
    if (replacement !== null) return replacement;
    return originalLoad.call(this, request, parent, isMain);
  };
  const core = fakeCore();
  const api = {
    core,
    onCustomEvent(name, handler) {
      const list = handlers.custom.get(name) ?? [];
      list.push(handler);
      handlers.custom.set(name, list);
    },
    emitCustomEvent(name, event) { for (const handler of handlers.custom.get(name) ?? []) handler(event); },
    onNpcDialogueVariant(handler) { handlers.variant.push(handler); },
    onNpcDialogueCondition(handler) { handlers.condition.push(handler); },
    onNpcInteraction(target, actions) { if (typeof target === "string" && actions) handlers.npcInteractions.set(target, actions); },
    onNpcsInteraction(names, actions) { for (const name of names) handlers.npcInteractions.set(name, actions); },
    onAnyNpcInteraction(actions) { handlers.anyNpcInteraction = actions; },
    onObjectInteraction(...args) { handlers.objects.push(args); },
    onObjectRoute() {}, onWalkRoute() {}, onPlayerProcess() {}, onPlayerLogin(h) { handlers.playerLogin.push(h); },
    onPlayerLogout(h) { handlers.playerLogout.push(h); }, onPlayerDeath() {}, onNpcDeath() {},
    onNpcHitModify() {}, onCombatHitRoll() {}, onShouldDropItemsOnDeath() {},
    onItemAction() {}, onItemOnItem() {}, onItemOnNpc() {}, onItemOnObject() {},
    registerArea(area) { handlers.area.push(area); },
    persistAttribute() {},
    spawnNpc(spec) { return { id: spec.id, x: spec.x, y: spec.y, z: spec.z, isRegistered: () => true, setArea() {}, getArea: () => null }; },
    removeNpc() {},
    sendMultiChatboxPrompt() {},
  };
  let pluginPath = path.resolve(__dirname, "../plugins/quests/quests/SongOfTheElves.Quest.js");
  if (!fs.existsSync(pluginPath)) pluginPath = path.resolve(__dirname, "up/server/plugins/quests/quests/SongOfTheElves.Quest.js");
  try {
    delete require.cache[require.resolve(pluginPath)];
    require(pluginPath)(api);
  } finally {
    Module._load = originalLoad;
  }
  const quest = quests.find((entry) => entry.key === "song_of_the_elves");
  return { api, core, handlers, runtime, calls, quest };
}

function makePlayer(core) {
  const attributes = new Map();
  const inventory = new Map();
  const sent = [];
  const messages = [];
  let area = null;
  let location = new core.Location(2445, 6092, 0);
  const player = {
    attributes, sent, messages,
    getUsername: () => "SoteTest", getDisplayName: () => "SoteTest",
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getLocation: () => location,
    moveTo: (next) => { location = next; },
    getArea: () => area,
    setArea: (next) => { area = next; },
    getInventory: () => ({
      getAmount: (id) => inventory.get(id) ?? 0,
      getFreeSlots: () => 20,
      adds: (id, amount = 1) => { inventory.set(id, (inventory.get(id) ?? 0) + amount); },
      deleteNumber: (id, amount = 1) => { inventory.set(id, (inventory.get(id) ?? 0) - amount); },
      setItem() {},
    }),
    getSkillManager: () => ({ getMaxLevel: () => 99, getCurrentLevel: () => 99 }),
    getEquipment: () => ({ get: () => null }),
    getPacketSender: () => new Proxy({ sendVarbit(id, value) { sent.push([id, value]); } }, { get: (t, k) => (k in t ? t[k] : () => {}) }),
    sendMessage: (message) => { messages.push(message); },
    isPlayer: () => true, isNpc: () => false, getAsPlayer() { return player; },
    getIndex: () => 1, getPrivateArea: () => area,
  };
  return player;
}

module.exports = { loadPlugin, makePlayer };
