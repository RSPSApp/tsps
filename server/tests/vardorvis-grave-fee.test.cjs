// A death at Vardorvis: the grave stands outside the rocks at a quarter of its fee until 5 kills (Wiki, Vardorvis).
// Real engine: every plugin loaded, a real Player, the real ritual site and the real death.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const Common = require("../plugins/bosses/vardorvis/Common.Vardorvis");
const Site = require("../plugins/bosses/vardorvis/Site.Vardorvis");
const Grave = require("../plugins/world/gravestones/Grave.Gravestones");

const WHIP = 4151;
let core;
let nextIndex = 1500;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
  }
}

/** A player outside the rocks with a whip to lose, skulled so that it is not kept. */
function makePlayer(t) {
  const player = new Player(null);
  const vars = new Map();
  const sender = new Proxy({}, { get: (_target, key) => (...args) => {
    if (key === "getVarbit" || key === "getVarp") return vars.get(args[0]) ?? 0;
    if (key === "sendVarbit") vars.set(args[0], args[1]);
    return key === "isSubInterfaceOpen" ? false : key === "getChatboxGroupId" ? -1 : sender;
  } });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true, write: () => true, getChannel: () => null });
  player.setIndex(nextIndex++);
  player.setUsername(`vardgrave${player.getIndex()}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setRegistered(true);
  player.needsPlacement = false;
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  player.resetAttributes();
  player.setHitpoints(99);
  PM.emitCustomEvent("gravestones:met-death", { player });
  const [x, y, z] = Common.data.site.outside;
  core.RegionManager.loadMapFiles(x, y, true);
  player.setLocation(new core.Location(x, y, z));
  player.getInventory().adds(WHIP, 1);
  player.setSkullTimer(100);
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
    player.setRegistered(false);
  });
  return player;
}

/** Into the ritual site, `quest` for Desert Treasure II's own fight. */
function enter(player, { awakened = false, quest = false } = {}) {
  if (quest) Site.enterQuest(player);
  else {
    Site.enter(player, awakened);
    tick(3);
  }
  assert.equal(player.getPrivateArea(), Site.sessionOf(player).area, "in the ritual site");
  player.setNeedsPlacement(false);
}

/** Dies there, leaving the whip in a grave outside the rocks: how much of the usual fee that grave costs. */
function die(player) {
  player.setHitpoints(0);
  tick(9);
  AreaManager.process(player);
  tick(3);
  assert.ok(player.getHitpoints() > 0, "alive again");
  const grave = player.getAttribute("gravestones:grave");
  assert.deepEqual([grave.x, grave.y, grave.z], [1117, 3428, 0]);
  assert.deepEqual(grave.items.map(({ id }) => id), [WHIP]);
  const usual = { player, items: grave.items, fee: 0 };
  PM.emitCustomEvent("gravestones:fee", usual);
  assert.ok(usual.fee > 0);
  return Grave.fee(player, grave) / usual.fee;
}

/** Kills him through his fight's own end. */
const kill = (player) => Site.sessionOf(player).fight.won();

test("four kills in, a death costs a quarter; five in, all of it", (t) => {
  const four = makePlayer(t);
  enter(four);
  for (let i = 0; i < 4; i++) kill(four);
  assert.equal(die(four), 0.25);

  const five = makePlayer(t);
  enter(five);
  for (let i = 0; i < 5; i++) kill(five);
  assert.equal(die(five), 1);
});

test("awakened kills don't count towards the five, and an awakened death pays by the normal ones", (t) => {
  const player = makePlayer(t);
  enter(player, { awakened: true });
  for (let i = 0; i < 6; i++) kill(player);
  assert.equal(Common.count(player, Common.AWAKENED_KILLS_ATTRIBUTE), 6);
  assert.equal(die(player), 0.25);

  const veteran = makePlayer(t);
  veteran.setAttribute(Common.KILLS_ATTRIBUTE, 5);
  enter(veteran, { awakened: true });
  assert.equal(die(veteran), 1);
});

test("a death in Desert Treasure II's own fight has the discount, and its kill is one of the five", (t) => {
  const player = makePlayer(t);
  enter(player, { quest: true });
  assert.equal(die(player), 0.25);

  const done = makePlayer(t);
  done.setAttribute(Common.KILLS_ATTRIBUTE, 4);
  enter(done, { quest: true });
  kill(done);
  assert.equal(Common.normalKills(done), 5);
  assert.equal(die(done), 1);
});

test("a count only the Combat Achievements hold is a kill count too", (t) => {
  const player = makePlayer(t);
  PM.emitCustomEvent("combat-achievements:kill", { player, monster: "Vardorvis", amount: 5 });
  assert.equal(Common.count(player, Common.KILLS_ATTRIBUTE), 0);
  enter(player);
  assert.equal(die(player), 1);
});
