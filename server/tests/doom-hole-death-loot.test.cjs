// Run after `yarn build`: node --test tests/doom-hole-death-loot.test.cjs
// Doom of Mokhaiotl: Wiki, "If the player descends into a deeper delve level and is killed by the Doom, they will
// forfeit all accumulated drops from that run", and "If the player completes a delve but leaves without claiming
// their loot, a chest across from the scoreboard can be searched to collect any unclaimed rewards."
// A death at the burrow hole, before descending, keeps the delve's loot for the lobby chest; a death after
// descending loses it. Real engine: every plugin loaded, a real Player, the run's own start and the real death task.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const GAP = [1313, 9555];
let core, Run, Rewards;
let nextIndex = 1900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  Run = require("../plugins/bosses/doom/Run.DoomOfMokhaiotl");
  Rewards = require("../plugins/bosses/doom/Rewards.DoomOfMokhaiotl");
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

/** Into a run, the first Doom beaten, and its burrow hole open with the delve's loot. */
function atTheHole(t) {
  const made = makePlayer(t);
  const { player } = made;
  Run.start(player);
  for (let i = 0; i < 40 && !Run.runOf(player)?.boss; i++) {
    player.getDialogueManager().reset?.();
    tick();
  }
  const run = Run.runOf(player);
  assert.ok(run?.boss, "the Doom is up");
  run.defeated();
  for (let i = 0; i < 20 && run.stage !== "hole"; i++) tick();
  assert.equal(run.stage, "hole");
  assert.ok(run.loot.length >= 1, "the delve rolled loot");
  return { ...made, run, loot: run.loot.map((item) => ({ ...item })) };
}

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

test("a death at the burrow hole keeps the delve's loot in the lobby chest", (t) => {
  const { player, messages, run, loot } = atTheHole(t);
  die(player);
  assert.equal(Run.runOf(player), null, "the run is over");
  assert.equal(run.stage, "ended");
  assert.deepEqual(ids(Rewards.unclaimed(player)), ids(loot));
  assert.ok(messages.includes("Your unclaimed loot waits in the chest in the lobby."), JSON.stringify(messages));
  assert.ok(!messages.includes("The loot you had earned is lost."));

  // Logged once, as it dropped: taking it from the chest adds it to the inventory and logs nothing more.
  const obtained = (id) => { const ask = { player, itemId: id, count: 0 }; PM.emitCustomEvent("collection-log:obtained", ask); return ask.count; };
  const before = loot.map(({ id }) => obtained(id));
  player.setLocation(new core.Location(1307, 9549, 0));
  assert.equal(Rewards.lookInChest({ player }), true);
  Rewards.clickTakeAll({ player });
  assert.deepEqual(Rewards.unclaimed(player), []);
  for (const { id, amount } of loot) assert.equal(player.getInventory().getAmount(id), amount);
  assert.deepEqual(loot.map(({ id }) => obtained(id)), before);
});

test("a death after descending loses the run's loot", (t) => {
  const { player, messages, run } = atTheHole(t);
  run.descend();
  for (let i = 0; i < 10 && run.level < 2; i++) tick();
  assert.equal(run.level, 2, "descended");
  die(player);
  assert.equal(Run.runOf(player), null);
  assert.deepEqual(Rewards.unclaimed(player), []);
  assert.ok(messages.includes("The loot you had earned is lost."), JSON.stringify(messages));
});
