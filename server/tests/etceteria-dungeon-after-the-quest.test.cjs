// Run after `yarn build`: node --test tests/etceteria-dungeon-after-the-quest.test.cjs
//
// The Miscellania and Etceteria dungeon once Royal Trouble is done (Wiki: the dungeon's page, revision 15395716, and
// Hole (Etceteria), revision 14728822): both ends lead in, the crevices, the lift, the tunnel and the ropeswings go both
// ways, and only the Giant Sea Snake's chamber is shut. The quest's own handler answered the crevices and did nothing
// from its completion on, its tunnel and its ropeswing led nowhere, and the hole had no code. Real Player, PlayerSession
// and ClientConnection, every plugin, the cache map; the locs are clicked with object_option packets. No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const TOWN = [2505, 10280, 0], LIFT_ROOM = [2505, 10283, 0], LEDGE = [2514, 10291, 0], PLANKS = [2510, 10287, 1];
const MIDDLE = [2585, 10259, 0], EAST = [2585, 10262, 0], EXIT = [2619, 10265, 0], ETCETERIA = [2620, 3864, 0];
const CRACK_IN = [15186, [2505, 10281]], CRACK_OUT = [15187, [2505, 10282]];
const LIFT_UP = [15239, [2508, 10288]], LIFT_DOWN = [15242, [2508, 10288]];
const TUNNEL_IN = [15188, [2511, 10287]], TUNNEL_OUT = [15189, [2514, 10290]];
const ROPE_OVER = [15252, [2539, 10299]], ROPE_BACK = [15216, [2539, 10296]];
const CREVICE_IN = [15194, [2585, 10260]], CREVICE_OUT = [15195, [2585, 10261]];
const HOLE = [15203, [2620, 3865]], WAY_UP = [15193, [2618, 10265]];
const SNAKE_CREVICE = [15196, [2617, 10272]];
const LIFT_STAGE = 2146;
const MISC_ATTRIBUTE = "royal-trouble:royal-misc";
let core;
let next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [x, y] of [TOWN, LEDGE, MIDDLE, EXIT, ETCETERIA]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const quest = (key) => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === key);

function actor(t, start) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("etceteria" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...start));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true, "the test player joins the world list");
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { messages.push(text); return send(text, ...rest); };
  const connection = new ClientConnection(channel);
  connection.player = player;
  t.after(() => {
    core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  return { player, connection, messages };
}

function tick(f) {
  core.World.processCycle++;
  core.TaskManager.process();
  f.connection.processTurnPackets();
  AreaManager.process(f.player);
  core.TaskManager.processWalkTo(f.player.getIndex());
  f.player.getMovementQueue().process();
  core.World.updateLocalNpcs(f.player, [...core.World.getNpcs()]);
  f.player.getSession().flushClient(core.World.processCycle);
  f.player.resetUpdating();
}
const ticks = (f, count) => { for (let i = 0; i < count; i++) tick(f); };
const xyz = (player) => { const p = player.getLocation(); return [p.getX(), p.getY(), p.getZ()]; };
async function click(f, id, [x, y]) {
  ticks(f, 2);
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  ticks(f, 10);
}
const key = "royal_trouble";
/** As the ::quest command and the quest packs leave it: the stage, and nothing the quest's own play would have set. */
function done(f, agility = 40) {
  quest(key).setStage(f.player, quest(key).completionValue);
  level(f, agility);
}
function level(f, agility) {
  const skills = f.player.getSkillManager();
  skills.setExperiences(core.Skill.AGILITY, core.SkillManager.getExperienceForLevel(agility), false);
  skills.setMaxLevel(core.Skill.AGILITY, agility);
  skills.setCurrentLevels(core.Skill.AGILITY, agility);
}
const agilityXp = (f) => f.player.getSkillManager().getExperience(core.Skill.AGILITY);
async function takes(f, loc, to, why = `loc ${loc[0]}`) {
  await click(f, ...loc);
  assert.deepEqual(xyz(f.player), to, why);
}
const put = (f, tile) => f.player.moveTo(new core.Location(...tile));

test("after Royal Trouble, the dungeon can be crossed from Miscellania to Etceteria and back", async (t) => {
  const f = actor(t, TOWN);
  done(f);
  const xp = agilityXp(f);
  await takes(f, CRACK_IN, LIFT_ROOM);
  assert.ok(f.messages.includes("You squeeze through the crack in the wall."));
  await takes(f, LIFT_UP, [2508, 10288, 1], "the lift needs no more coal");
  await takes(f, TUNNEL_IN, LEDGE);
  put(f, [2539, 10299, 0]);
  await takes(f, ROPE_OVER, [2543, 10299, 0]);
  put(f, MIDDLE);
  await takes(f, CREVICE_IN, EAST);
  assert.equal(agilityXp(f) - xp, 3, "one Agility experience for each of the three ways in");
  put(f, EXIT);
  await takes(f, WAY_UP, ETCETERIA);
  await takes(f, HOLE, EXIT);
  put(f, EAST);
  await takes(f, CREVICE_OUT, MIDDLE);
  put(f, [2541, 10296, 0]);
  await takes(f, ROPE_BACK, [2536, 10296, 0]);
  put(f, LEDGE);
  await takes(f, TUNNEL_OUT, PLANKS);
  await takes(f, LIFT_DOWN, [2508, 10288, 0]);
  await takes(f, CRACK_OUT, TOWN);
  assert.equal(agilityXp(f) - xp, 3, "and none on the way out");
});

test("the lift is at the end its player arrives at", async (t) => {
  const f = actor(t, TOWN);
  done(f);
  await takes(f, CRACK_IN, LIFT_ROOM);
  await takes(f, LIFT_UP, [2508, 10288, 1]);
  put(f, TOWN);
  await takes(f, CRACK_IN, LIFT_ROOM);
  assert.equal(f.player.getPacketSender().getVarbit(LIFT_STAGE), 7, "left at the top, it is down again");
  await takes(f, LIFT_UP, [2508, 10288, 1]);
  await takes(f, LIFT_DOWN, [2508, 10288, 0]);
  put(f, LEDGE);
  await takes(f, TUNNEL_OUT, PLANKS);
  assert.equal(f.player.getPacketSender().getVarbit(LIFT_STAGE), 9, "from the caves, it is up");
});

test("the snake's chamber stays shut after the quest", async (t) => {
  const f = actor(t, [2617, 10271, 0]);
  done(f, 99);
  await takes(f, SNAKE_CREVICE, [2617, 10271, 0]);
});

test("going deeper takes 40 Agility, going back does not", async (t) => {
  const f = actor(t, TOWN);
  done(f, 39);
  await takes(f, CRACK_IN, TOWN);
  put(f, MIDDLE);
  await takes(f, CREVICE_IN, MIDDLE);
  assert.equal(f.messages.filter((line) => line === "You need an Agility level of 40 to go further into the dungeon.").length, 2);
  put(f, EAST);
  await takes(f, CREVICE_OUT, MIDDLE);
  put(f, LEDGE);
  await takes(f, TUNNEL_OUT, PLANKS);
  put(f, LIFT_ROOM);
  await takes(f, CRACK_OUT, TOWN);
});

test("during the quest, the ways out lead out", async (t) => {
  const f = actor(t, EAST);
  quest(key).setStage(f.player, 20);
  await takes(f, CREVICE_OUT, MIDDLE);
  put(f, LEDGE);
  await takes(f, TUNNEL_OUT, PLANKS);
  put(f, LIFT_ROOM);
  await takes(f, CRACK_OUT, TOWN);
});

test("before the quest, neither end lets a player in", async (t) => {
  const f = actor(t, TOWN);
  level(f, 99);
  await takes(f, CRACK_IN, TOWN);
  put(f, ETCETERIA);
  await takes(f, HOLE, ETCETERIA);
});

test("with the snake dead and the quest not done, the guard at the hole keeps the player out", async (t) => {
  const f = actor(t, ETCETERIA);
  quest(key).setStage(f.player, 20);
  f.player.setAttribute(MISC_ATTRIBUTE, 120);
  const sender = f.player.getPacketSender();
  sender.sendVarbit(2141, 120);
  const heard = [];
  const sendString = sender.sendString.bind(sender);
  t.mock.method(sender, "sendString", (text, ...rest) => { heard.push(String(text)); return sendString(text, ...rest); });
  await takes(f, HOLE, ETCETERIA);
  assert.ok(heard.some((text) => text.replace(/<br>/g, " ").includes("You can't go down there.")), JSON.stringify(heard));
});

test("a login settles an account completed before this", async (t) => {
  const f = actor(t, ETCETERIA);
  f.player.setAttribute(`quest.${key}.stage`, 30);
  assert.equal(quest(key).isComplete(f.player), true);
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  await takes(f, HOLE, EXIT);
});
