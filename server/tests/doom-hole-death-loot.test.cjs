// Run after `yarn build`: node --test tests/doom-hole-death-loot.test.cjs
// Doom of Mokhaiotl, Wiki (death): "The delve level is reset to 1, and all drops from that run are lost." Any death in
// a run loses its loot, at a burrow hole too, on any level, and nothing of it is logged. Wiki (drops): "If the player
// completes a delve but leaves without claiming their loot, a chest across from the scoreboard can be searched to
// collect any unclaimed rewards." Real engine: every plugin loaded, a real Player, the run's own start and the real
// death task.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
require("../plugins/bosses/doom/Records.DoomOfMokhaiotl").resetWorld();

const GAP = [1313, 9555];
const SUN_KISSED_BONES = 29378;
let core, Run, Rewards, Loot;
let nextIndex = 1900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  Run = require("../plugins/bosses/doom/Run.DoomOfMokhaiotl");
  Rewards = require("../plugins/bosses/doom/Rewards.DoomOfMokhaiotl");
  Loot = require("../plugins/bosses/doom/Loot.DoomOfMokhaiotl");
});
after(() => PM.emitServerShutdown({}));

function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    for (const [queue, add] of [[core.World.getAddNPCQueue(), true], [core.World.getRemoveNPCQueue(), false]]) {
      while (queue.length > 0) {
        const npc = queue.shift();
        if (!npc || npc.isRegistered() === add) continue;
        core.World.getNpcs()[add ? "add" : "remove"](npc);
        npc.setRegistered(add);
      }
    }
  }
}

function makePlayer(t) {
  const player = new Player(null);
  const vars = new Map();
  const messages = [];
  const sender = new Proxy({}, { get: (_target, key) => (...args) => {
    if (key === "getVarbit" || key === "getVarp") return vars.get(args[0]) ?? 0;
    if (key === "sendVarbit") vars.set(args[0], args[1]);
    if (key === "sendMessage") messages.push(String(args[0]));
    return key === "isSubInterfaceOpen" ? false : key === "getChatboxGroupId" ? -1 : sender;
  } });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true, write: () => true, getChannel: () => null });
  player.setIndex(nextIndex++);
  player.setUsername(`delver${player.getIndex()}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setRegistered(true);
  player.needsPlacement = false;
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  player.resetAttributes();
  player.setHitpoints(99);
  core.RegionManager.loadMapFiles(GAP[0], GAP[1], true);
  player.setLocation(new core.Location(GAP[0], GAP[1], 0));
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
    player.setRegistered(false);
  });
  return { player, messages };
}

/** Random numbers for the real loot roll: the table entry, then its quantity (the last one repeats, and wins nothing else). */
const GOLD_ORE = [0.5]; // noted, one slot
const FULL_OF_BONES = [0.82, 0.999]; // Sun-kissed bones, one slot each: the most a first delve gives, 38

/** Every delve's roll goes as `luck` says, and also gives a logged item (Mokhaiotl cloth), as collection-log-popup-tick does. */
function rollCloth(t, luck) {
  const roll = Loot.roll;
  t.mock.method(Loot, "roll", (level, _random, boost) => {
    let next = 0;
    const rolled = roll(level, () => luck[Math.min(next++, luck.length - 1)], boost);
    rolled.items.push({ id: Loot.ITEM.MOKHAIOTL_CLOTH, amount: 1 });
    return rolled;
  });
}

/** The Doom up, beaten, and its burrow hole open. */
function beat(player, run) {
  for (let i = 0; i < 40 && !run.boss; i++) {
    player.getDialogueManager().reset?.();
    tick();
  }
  assert.ok(run.boss, "the Doom is up");
  run.defeated();
  for (let i = 0; i < 20 && run.stage !== "hole"; i++) tick();
  assert.equal(run.stage, "hole");
}

/** Into a run, the first Doom beaten, and its burrow hole open with the delve's loot. */
function atTheHole(t, luck = GOLD_ORE) {
  rollCloth(t, luck);
  const made = makePlayer(t);
  const { player } = made;
  Run.start(player);
  const run = Run.runOf(player);
  beat(player, run);
  assert.ok(run.loot.length >= 1, "the delve rolled loot");
  return { ...made, run, loot: run.loot.map((item) => ({ ...item })) };
}

const obtained = (player, id) => { const ask = { player, itemId: id, count: 0 }; PM.emitCustomEvent("collection-log:obtained", ask); return ask.count; };
const cloth = (items) => items.filter(({ id }) => id === Loot.ITEM.MOKHAIOTL_CLOTH).reduce((sum, { amount }) => sum + amount, 0);

/** The real death: the death task, the run's own death hook, out to the lobby. */
function die(player) {
  player.setSkullTimer(0);
  player.setHitpoints(99);
  player.appendDeath();
  tick(9);
  AreaManager.process(player);
  tick(3);
}

const ids = (items) => items.map(({ id, amount }) => `${id}x${amount}`).sort();

/** Died with the loot waiting: none of it in the lobby chest, the loss message, nothing logged. */
function assertLost(player, messages) {
  assert.equal(Run.runOf(player), null, "the run is over");
  assert.deepEqual(Rewards.unclaimed(player), [], "the lobby chest is empty");
  assert.ok(messages.includes("The loot you had earned is lost."), JSON.stringify(messages));
  assert.ok(!messages.includes("Your unclaimed loot waits in the chest in the lobby."));
  assert.equal(obtained(player, Loot.ITEM.MOKHAIOTL_CLOTH), 0, "lost loot is not logged");
}

test("a death at the first Doom's burrow hole loses the loot", (t) => {
  const { player, messages, loot } = atTheHole(t);
  assert.equal(cloth(loot), 1);
  assert.equal(obtained(player, Loot.ITEM.MOKHAIOTL_CLOTH), 0, "nothing logged on the kill");
  die(player);
  assertLost(player, messages);
});

test("a death after descending, before the next Doom is beaten, loses the loot", (t) => {
  const { player, messages, run } = atTheHole(t);
  run.descend();
  for (let i = 0; i < 10 && run.level < 2; i++) tick();
  assert.equal(run.level, 2, "descended");
  die(player);
  assertLost(player, messages);
});

test("a death at the second Doom's burrow hole loses both delves' loot", (t) => {
  const { player, messages, run } = atTheHole(t);
  run.descend();
  for (let i = 0; i < 10 && run.level < 2; i++) tick();
  assert.equal(run.level, 2, "descended");
  beat(player, run);
  assert.equal(cloth(run.loot), 2, "both delves' loot is waiting");
  die(player);
  assertLost(player, messages);
});

test("leaving without claiming leaves the loot in the lobby chest, logged once", (t) => {
  const { player, messages, run, loot } = atTheHole(t);
  assert.equal(obtained(player, Loot.ITEM.MOKHAIOTL_CLOTH), 0);
  run.end("exit");
  assert.equal(Run.runOf(player), null);
  assert.deepEqual(ids(Rewards.unclaimed(player)), ids(loot));
  assert.ok(messages.includes("Your unclaimed loot waits in the chest in the lobby."), JSON.stringify(messages));
  assert.equal(obtained(player, Loot.ITEM.MOKHAIOTL_CLOTH), 1, "logged as it is kept");
  player.setLocation(new core.Location(1307, 9549, 0));
  assert.equal(Rewards.lookInChest({ player }), true);
  Rewards.clickTakeAll({ player });
  assert.deepEqual(Rewards.unclaimed(player), []);
  for (const { id, amount } of loot) assert.equal(player.getInventory().getAmount(id), amount);
  assert.equal(obtained(player, Loot.ITEM.MOKHAIOTL_CLOTH), 1, "not logged again by Take-all");
});

test("Take-all at the lobby chest leaves what doesn't fit there, until there is room", (t) => {
  const { player, messages, run, loot } = atTheHole(t, FULL_OF_BONES);
  const [bones] = loot;
  assert.deepEqual(ids(loot), [`${SUN_KISSED_BONES}x38`, `${Loot.ITEM.MOKHAIOTL_CLOTH}x1`].sort());
  run.end("exit");
  player.setLocation(new core.Location(1307, 9549, 0));
  assert.equal(Rewards.lookInChest({ player }), true);
  const inventory = player.getInventory();
  Rewards.clickTakeAll({ player });
  assert.equal(inventory.getAmount(bones.id), 28, "a full inventory");
  assert.deepEqual(ids(Rewards.unclaimed(player)), [`${bones.id}x10`, `${Loot.ITEM.MOKHAIOTL_CLOTH}x1`].sort());
  assert.ok(messages.includes("You don't have enough inventory space."), JSON.stringify(messages));
  Rewards.clickTakeAll({ player });
  assert.deepEqual(ids(Rewards.unclaimed(player)), [`${bones.id}x10`, `${Loot.ITEM.MOKHAIOTL_CLOTH}x1`].sort(), "still full: nothing moves");
  inventory.resetItems();
  Rewards.clickTakeAll({ player });
  assert.deepEqual([inventory.getAmount(bones.id), inventory.getAmount(Loot.ITEM.MOKHAIOTL_CLOTH)], [10, 1], "the rest");
  assert.deepEqual(Rewards.unclaimed(player), []);
  assert.equal(obtained(player, Loot.ITEM.MOKHAIOTL_CLOTH), 1, "logged once");
});
