// Run after `yarn build`: node --test tests/hunter-nets-after-death.test.cjs
// A player's set drift nets keep catching after the player dies: only leaving the world stops the check. A death used
// to stop it until the player's next login.
// Real engine: every plugin loaded, real logins, logouts and deaths, the plugin's own game task.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const DriftNets = require("../plugins/skills/hunter/DriftNets.Hunter");

const LUMBRIDGE = [3222, 3218, 0];
const NET = 1; // any anchor: the passive check goes over the set nets
let core;
let nextIndex = 1500;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(LUMBRIDGE[0], LUMBRIDGE[1]);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
  }
}

/** A player who logs in with one drift net set. */
function hunter(t) {
  const player = new Player(null);
  const sender = new Proxy({}, { get: (_target, key) => () => {
    if (key === "getVarbit" || key === "getVarp") return 0;
    return key === "isSubInterfaceOpen" ? false : key === "getChatboxGroupId" ? -1 : sender;
  } });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true, write: () => true, getChannel: () => null });
  player.setIndex(nextIndex++);
  player.setUsername(`netdeath${player.getIndex()}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setRegistered(true);
  player.needsPlacement = false;
  for (const skill of [core.Skill.HITPOINTS, core.Skill.HUNTER, core.Skill.FISHING]) {
    player.getSkillManager().setMaxLevels(skill, 70, false).setCurrentLevel(skill, 70, false);
  }
  player.resetAttributes();
  player.setHitpoints(70);
  player.setLocation(new core.Location(...LUMBRIDGE));
  DriftNets.state(player).nets[NET] = { count: 0, last: Date.now() };
  const f = { player, net: () => DriftNets.state(player).nets[NET].count };
  /** A minute goes by for the net, and a tick for the check. */
  f.minute = () => { DriftNets.state(player).nets[NET].last -= 60_000; tick(); };
  f.logout = () => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
    player.setRegistered(false);
  };
  PM.emitPlayerLogin({ player, username: player.getUsername() });
  t.after(f.logout);
  return f;
}

function die({ player }) {
  player.appendDeath();
  tick(9);
  assert.ok(player.getHitpoints() > 0, "respawned");
}

test("a drift net catches a shoal a minute, and still does after its owner dies", (t) => {
  const f = hunter(t);
  const xp = () => f.player.getSkillManager().getExperience(core.Skill.FISHING);
  f.minute();
  assert.equal(f.net(), 1);
  die(f);
  const before = xp();
  f.minute();
  f.minute();
  assert.equal(f.net(), 3);
  assert.ok(xp() > before, "with its Fishing experience");
  die(f);
  f.minute();
  assert.equal(f.net(), 4, "and after a second death");
});

test("a player who has left the world catches nothing", (t) => {
  const f = hunter(t);
  die(f);
  f.logout();
  f.minute();
  assert.equal(f.net(), 0);
});
