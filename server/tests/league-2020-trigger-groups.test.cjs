// Trailblazer 2020 task groups the plain-kind harness (league-trigger-harness.test.cjs) cannot drive: the worn-set kinds
// (`equip-all`, `equip-any-set`, `equip-each`, through the real Wear click), `hunt` (`hunter:success`) and `agility-laps`
// (`agility:lap`). Each task of a kind with no area, place or other condition completes on its own deed, or this fails it by id.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { GameConstants } = require("../dist/game/GameConstants");

let core;
let next = 2700;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

let TYPE = 2;
const tasks = () => {
  const overlay = require("../plugins/modes/data/league-task-triggers.json")[String(TYPE)];
  return require("../plugins/modes/data/league-tasks.json").leagues[String(TYPE)].tasks.map((task) => (overlay[task.id] ? { ...task, trigger: overlay[task.id] } : task));
};
const plain = (trigger, extra) => Object.keys(trigger).every((key) => ["kind", "count", ...extra].includes(key));

function character(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`groups${next}`);
  player.setProfile("league");
  player.setRegistered(true);
  player.setLocation(new core.Location(1666, 3136, 0));
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true, profile: "league" });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.setAttribute("league:tutorial-stage", 14);
  player.setAttribute("league:type", TYPE);
  player.setAttribute("league:areas", Array.from({ length: 30 }, (_, index) => index));
  player.moveTo(new core.Location(1666, 3136, 0));
  player.needsPlacement = false;
  player.getInventory().resetItems();
  player.getPacketSender().sendInterfaceRemoval();
  const manager = player.getSkillManager();
  for (const skill of Object.values(core.Skill).filter((each) => each instanceof core.Skill)) { manager.setMaxLevel(skill, 99); manager.setCurrentLevel(skill, 99); }
  // Worn sets ask their quests (rock-shell: The Fremennik Trials).
  for (const quest of require("../plugins/quests/QuestRuntime").getRegisteredQuests()) quest.setStage(player, quest.completionValue);
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, connection };
}

const completed = (f) => {
  const query = { player: f.player, ids: [] };
  PM.emitCustomEvent("league:completed-tasks", query);
  return query.ids;
};

let itemIds = null;
function itemId(name) {
  if (typeof name === "number") return name;
  if (!itemIds) {
    itemIds = new Map();
    for (let id = 0; id < core.CacheDefinitions.getCounts().items; id++) {
      const definition = core.CacheDefinitions.getItem(id);
      const key = definition?.name?.toLowerCase();
      if (key && key !== "null" && !itemIds.has(key) && !(definition.noteTemplate >= 0 || definition.placeholderTemplate >= 0)) itemIds.set(key, id);
    }
  }
  const id = itemIds.get(name.toLowerCase());
  assert.ok(id !== undefined, `no item ${name}`);
  return id;
}
/** The concrete item ids one trigger unit asks worn: a name or id, the first of a list, every part of an `{ all }`. */
const leaves = (unit) => (Array.isArray(unit) ? leaves(unit[0]) : unit && typeof unit === "object" ? unit.all.flatMap(leaves) : [itemId(unit)]);

async function ticks(f, count) {
  for (let i = 0; i < count; i++) {
    core.TaskManager.processWalkTo(f.player.getIndex());
    f.player.getMovementQueue().process();
    core.TaskManager.process();
  }
}
async function wear(f, id) {
  f.player.getInventory().add(new core.Item(id, 1), true);
  await f.connection.dispatch([{ type: "inventory_action", slot: f.player.getInventory().getSlotForItemId(id), itemId: id, widgetId: 149 << 16, option: "Wear", optionIndex: 2 }]);
  f.connection.processTurnPackets();
  await ticks(f, 3);
}

const units = {
  "equip-all": (trigger) => [trigger.items],
  "equip-any-set": (trigger) => [trigger.sets[0]],
  "equip-each": (trigger) => trigger.items.map((unit) => [unit]),
};
const NAMES = { 2: "Trailblazer 2020", 4: "Trailblazer Reloaded", 5: "Raging Echoes", 6: "Demonic Pacts" };
for (const type of [2, 4, 5, 6]) for (const [kind, groups] of Object.entries(units)) {
  test(`${NAMES[type]}: every plain ${kind} task completes once its items are worn by the real wear click`, async (t) => {
    TYPE = type;
    areaTiles = null;
    const failures = [];
    let driven = 0;
    for (const task of tasks().filter((each) => each.trigger?.kind === kind && plain(each.trigger, ["items", "sets", "any"]))) {
      const f = character(t);
      try {
        const ids = groups(task.trigger).map((group) => group.flatMap(leaves));
        for (const [index, group] of ids.entries()) {
          for (const id of group) await wear(f, id);
          if (index < ids.length - 1 && completed(f).includes(task.id)) failures.push(`${task.id}: done before its last unit`);
        }
        driven++;
        if (!completed(f).includes(task.id)) failures.push(`${task.id}: ${JSON.stringify(task.trigger.items ?? task.trigger.sets).slice(0, 120)}`);
      } catch (error) {
        failures.push(`${task.id}: ${error.message}`);
      }
    }
    t.diagnostic(`${NAMES[type]} ${kind}: ${driven} driven`);
    if (type === 2) assert.ok(driven > 0);
    assert.deepEqual(failures, []);
  });
}

const npcId = (name) => core.CacheDefinitions.getNpcId(name) ?? [...Array(20000).keys()].find((each) => core.CacheDefinitions.getNpc(each)?.name?.toLowerCase() === name.toLowerCase());
let areaTiles = null;
function tileInArea(area) {
  if (!areaTiles) {
    areaTiles = new Map();
    for (let x = 1000; x < 4000; x += 16) for (let y = 2500; y < 4200; y += 16) {
      const query = { x, y, league: TYPE, area: null };
      PM.emitCustomEvent("league:area-at", query);
      if (query.area !== null && !areaTiles.has(query.area)) areaTiles.set(query.area, [x, y]);
    }
  }
  return areaTiles.get(area);
}
function stand(f, trigger) {
  if (trigger.area === undefined) return;
  const tile = tileInArea(trigger.area);
  assert.ok(tile, `no tile in area ${trigger.area}`);
  f.player.moveTo(new core.Location(tile[0], tile[1], 0));
  f.player.needsPlacement = false;
}

const EVENTS = {
  hunt: { extra: ["npcs", "area"], emit: (f, trigger) => PM.emitCustomEvent("hunter:success", { player: f.player, npcId: npcId(trigger.npcs[0]), catches: 1 }) },
  "agility-laps": { extra: ["courses", "area"], emit: (f, trigger) => PM.emitCustomEvent("agility:lap", { player: f.player, course: trigger.courses[0], count: 1 }) },
};
for (const [kind, { extra, emit }] of Object.entries(EVENTS)) {
  test(`Trailblazer 2020: every plain ${kind} task completes on its own deed`, (t) => {
    TYPE = 2;
    areaTiles = null;
    const failures = [];
    let driven = 0;
    for (const task of tasks().filter((each) => each.trigger?.kind === kind && plain(each.trigger, extra))) {
      const f = character(t);
      const need = Number(task.trigger.count) || 1;
      try {
        for (let n = 1; n <= need; n++) {
          if (completed(f).includes(task.id)) { failures.push(`${task.id}: done at ${n - 1} of ${need}`); break; }
          stand(f, task.trigger);
          emit(f, task.trigger);
        }
        driven++;
        if (!completed(f).includes(task.id)) failures.push(`${task.id}: ${JSON.stringify(task.trigger)}`);
      } catch (error) {
        failures.push(`${task.id}: ${error.message}`);
      }
    }
    t.diagnostic(`${kind}: ${driven} driven`);
    assert.ok(driven > 0);
    assert.deepEqual(failures, []);
  });
}
