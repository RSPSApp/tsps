const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PluginManager } = require("../dist/plugins/PluginManager");
const core = PluginManager.getCoreApi();
const registerGarden = require("../plugins/quests/quests/GardenOfTranquillity.Quest");

before(async () => {
  await CachePipeline.initialize(process.cwd());
  core.ObjectDefinition.init();
  core.RegionManager.init();
});

function api() {
  const noop = () => {};
  return {
    core,
    persistAttribute: noop,
    onInterfaceActionButton: noop,
    onInterfaceActionClick: noop,
    onItemAction: noop,
    onCustomEvent: noop,
    onServerShutdown: noop,
    onPlayerLogin: noop,
    onPlayerLogout: noop,
    onPlayerDisconnect: noop,
    onNpcDialogueVariant: noop,
    onNpcDialogueCondition: noop,
    onItemOnObject: noop,
    onItemOnItem: noop,
    onItemOnNpc: noop,
    onObjectInteraction: noop,
    onNpcInteraction: noop,
    emitCustomEvent: noop,
  };
}

function player(t) {
  const p = new Player(null);
  p.setRegistered(true);
  t.mock.method(p, "getSession", () => ({ sendClientPacket: () => true, write() {} }));
  p.setAttribute("quest.garden_of_tranquillity.stage", 60);
  return p;
}

// Without the Farming plugin the clock falls back to a plain five-minute grid; these times sit on it.
const CYCLE = 5 * 60 * 1000;
const BASE = 5_666_666 * CYCLE + 60 * 1000; // a minute into a growth cycle

test("after the quest the white tree grows a fruit on each growth tick, from none, up to four (capture ticks 8032-8181)", (t) => {
  registerGarden(api());
  const garden = registerGarden._test;
  const p = player(t);
  const realNow = Date.now;
  let now = BASE;
  Date.now = () => now;
  t.after(() => {
    Date.now = realNow;
    garden.handleLogout({ player: p });
    core.TaskManager.cancelTasks(p);
  });

  garden.vset(p, garden.VARBIT_WHITE_TREE, 8);
  garden.refreshWhiteTreeFruit(p);
  assert.equal(garden.whiteTreeFruitCount(p), 0, "a bare tree at completion, as live");
  assert.equal(garden.timerOf(p, garden.WHITE_TREE_FRUIT_DUE), BASE - 60 * 1000 + CYCLE, "the next growth tick is due");
  assert.equal(garden.whiteTreeNextFruitDelayTicks(p), (CYCLE - 60 * 1000) / 600, "the task wakes on the next growth tick");

  now += 3 * 60 * 1000;
  garden.refreshWhiteTreeFruit(p);
  assert.equal(garden.whiteTreeFruitCount(p), 0, "no growth tick yet");
  now += 2 * 60 * 1000;
  garden.refreshWhiteTreeFruit(p);
  assert.equal(garden.whiteTreeFruitCount(p), 1, "the growth tick grows one");
  now += 10 * CYCLE;
  garden.refreshWhiteTreeFruit(p);
  assert.equal(garden.whiteTreeFruitCount(p), garden.WHITE_TREE_MAX_FRUIT, "never more than four");
  assert.equal(garden.timerOf(p, garden.WHITE_TREE_FRUIT_DUE), 0, "a full tree stops counting");
});

test("a pick takes a fruit two ticks later, 12 XP, and restarts the count (capture ticks 8328-8330)", (t) => {
  registerGarden(api());
  const garden = registerGarden._test;
  const p = player(t);
  const location = new core.Location(3229, 3474, 0);
  const realNow = Date.now;
  let now = BASE;
  Date.now = () => now;
  t.after(() => {
    Date.now = realNow;
    garden.handleLogout({ player: p });
    core.TaskManager.cancelTasks(p);
  });

  garden.vset(p, garden.VARBIT_WHITE_TREE, 8 + garden.WHITE_TREE_MAX_FRUIT);
  garden.pickWhiteTreeFruit(p, location);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.WHITE_TREE_FRUIT), 0, "not on the click's tick");
  const xp = p.getSkillManager().getExperience(core.Skill.FARMING);
  garden.takeWhiteTreeFruit(p);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.WHITE_TREE_FRUIT), 1);
  assert.equal(p.getSkillManager().getExperience(core.Skill.FARMING) - xp, 12);
  assert.equal(garden.whiteTreeFruitCount(p), 3);
  assert.equal(garden.timerOf(p, garden.WHITE_TREE_FRUIT_DUE), BASE - 60 * 1000 + CYCLE, "counting from the next growth tick");
  const task = garden.whiteTreeFruitTasks.get(p);
  assert.ok(task?.isRunning(), "picking schedules the online refill task");

  now += CYCLE;
  task.execute();
  assert.equal(garden.whiteTreeFruitCount(p), garden.WHITE_TREE_MAX_FRUIT, "the next growth tick refills it");
  assert.equal(task.isRunning(), false, "the task stops once the tree is full");
});

test("a save from before keeps its fruit timer: the next fruit five minutes after the last change", (t) => {
  registerGarden(api());
  const garden = registerGarden._test;
  const p = player(t);
  const realNow = Date.now;
  let now = BASE;
  Date.now = () => now;
  t.after(() => { Date.now = realNow; garden.handleLogout({ player: p }); core.TaskManager.cancelTasks(p); });
  garden.vset(p, garden.VARBIT_WHITE_TREE, 8 + 2);
  garden.setTimer(p, garden.WHITE_TREE_FRUIT_TIMER, now - 60 * 1000);
  garden.refreshWhiteTreeFruit(p);
  assert.equal(garden.timerOf(p, garden.WHITE_TREE_FRUIT_DUE), now + 4 * 60 * 1000);
  assert.equal(garden.timerOf(p, garden.WHITE_TREE_FRUIT_TIMER), 0, "moved to the new key");
  now += 4 * 60 * 1000;
  garden.refreshWhiteTreeFruit(p);
  assert.equal(garden.whiteTreeFruitCount(p), 3);
});

test("logout stops the refill task and the saved timer resumes it after relog", (t) => {
  registerGarden(api());
  const garden = registerGarden._test;
  const p = player(t);
  const location = new core.Location(3229, 3474, 0);
  const realNow = Date.now;
  let now = BASE;
  Date.now = () => now;
  t.after(() => {
    Date.now = realNow;
    garden.handleLogout({ player: p });
    core.TaskManager.cancelTasks(p);
  });

  garden.vset(p, garden.VARBIT_WHITE_TREE, 8 + garden.WHITE_TREE_MAX_FRUIT);
  garden.pickWhiteTreeFruit(p, location);
  garden.takeWhiteTreeFruit(p);
  const running = garden.whiteTreeFruitTasks.get(p);
  assert.ok(running?.isRunning());

  garden.handleLogout({ player: p });
  assert.equal(running.isRunning(), false, "logout stops the online task");
  assert.equal(core.TaskManager.hasActiveTask(p, "WhiteTreeFruitTask"), false);

  now += CYCLE;
  garden.refreshGrowth(p);
  assert.equal(garden.whiteTreeFruitCount(p), garden.WHITE_TREE_MAX_FRUIT, "the saved timer is applied on return");
  assert.equal(core.TaskManager.hasActiveTask(p, "WhiteTreeFruitTask"), false, "a full tree needs no task");
});
