// Run after `yarn build`: node --test tests/fremennik-isles-troll-king-lair.test.cjs
//
// The Fremennik Isles, from the caves' north bridge to the Ice Troll King's head (#6715 item 8). Real engine: every plugin
// loaded, the real map and NPC definitions, real object clicks (ObjectActionPacketListener) and World.process() ticks. Only the
// network is stubbed. Sources and timings: plugins/quests/fremennikisles/King.FremennikIsles.js.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const KING = 5822, HEAD = 10842, CORPSE = 21622, CORPSE_NO_HEAD = 21623;
const NORTH_BRIDGE = [21316, 2385, 10263], NORTH_BRIDGE_SOUTH_END = [21317, 2385, 10260], EAST_BRIDGE_WEST_END = [21319, 2394, 10258];
const NORTH_LANDING = [2385, 10264, 1];
const KILLS = "quest.the_fremennik_isles.troll-kills";
const SLAIN = "quest.the_fremennik_isles.king-slain";
const REACH = 5776, HOLD_ALOFT = 5777;
let core, quest;
let next = 0;

before(async () => {
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(path.resolve(__dirname, ".."));
  const config = require("../dist/game/definition/WorldDefinition");
  const readConfig = config.readWorldConfig;
  const noAdmin = mock.method(config, "readWorldConfig", (...args) => {
    const actual = readConfig(...args);
    return { ...actual, plugins: { ...actual.plugins, WorldAdmin: false } };
  });
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  noAdmin.mock.restore();
  core = PM.getCoreApi();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const at of [[2385, 10264], [2385, 10250], [2398, 10258]]) core.RegionManager.loadMapFiles(...at);
  PM.emitServerStartup({});
  quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "the_fremennik_isles");
  assert.ok(quest, "The Fremennik Isles is registered");
});
after(() => PM.emitServerShutdown({}));

function actor(t, { stage = 19, kills = 10, at = [2385, 10266, 1], slain = false } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername(`trollking${next++}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...at));
  for (const skill of core.Skill.values()) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  player.setHitpoints(99);
  assert.equal(core.World.getPlayers().add(player), true);
  player.setNeedsPlacement(false);
  quest.setStage(player, stage);
  player.setAttribute(KILLS, kills);
  if (slain) player.setAttribute(SLAIN, 1);

  const f = { player, messages: [], anims: [], cameras: [], chats: [], start: 0 };
  const sender = player.getPacketSender();
  const typed = sender.sendTypedMessage.bind(sender);
  t.mock.method(sender, "sendMessage", (text) => { f.messages.push(text); return sender; });
  t.mock.method(sender, "sendTypedMessage", (type, text, ...rest) => { f.messages.push(text); return typed(type, text, ...rest); });
  const move = sender.sendCameraMoveTo.bind(sender), reset = sender.sendCameraReset.bind(sender);
  t.mock.method(sender, "sendCameraMoveTo", (x, y, height, rates) => { f.cameras.push([f.now(), "move", ...f.source(x, y), height, rates.rate, rates.rate2]); return move(x, y, height, rates); });
  t.mock.method(sender, "sendCameraReset", () => { f.cameras.push([f.now(), "reset"]); return reset(); });
  const animate = player.performAnimation.bind(player);
  t.mock.method(player, "performAnimation", (value) => { f.anims.push([f.now(), value.getId()]); animate(value); });
  const say = player.forceChat.bind(player);
  t.mock.method(player, "forceChat", (text) => { f.chats.push([f.now(), text]); return say(text); });

  f.now = () => core.World.getProcessCycle() - f.start;
  f.mark = () => { f.start = core.World.getProcessCycle(); f.anims.length = f.cameras.length = 0; };
  f.source = (x, y) => {
    const area = player.getPrivateArea();
    if (!area?.toSource) return [x, y];
    const tile = area.toSource(new core.Location(x, y, 1));
    return [tile.getX(), tile.getY()];
  };
  f.at = () => [...f.source(player.getLocation().getX(), player.getLocation().getY()), player.getLocation().getZ()];
  // By name: a first death ends in Death's Office, which is a private area too.
  f.inLair = () => /Ice Troll King's lair/.test(player.getPrivateArea()?.getName?.() ?? "");
  f.stage = () => quest.getStage(player);
  f.has = (id) => player.getInventory().getAmount(id);
  t.after(() => {
    if (player.isRegistered()) leave(f);
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
    tick(2);
  });
  return f;
}

/** What the world does with a player who logs out: Player.onLogout, the area's leave before the logout hooks. */
const leave = (f) => core.World.getPlayers().removes(f.player);

const tick = (n = 1) => { for (let i = 0; i < n; i++) core.World.process(); };
function until(what, done, limit = 40) {
  for (let i = 0; i < limit; i++) {
    if (done()) return i;
    tick();
  }
  assert.fail(`${limit} ticks without: ${what}`);
}

/** The real tile, or the copy's tile that stands for it. */
function tileFor(f, x, y) {
  const area = f.player.getPrivateArea();
  return area?.sourceTile ? area.sourceTile(x, y, 1) : new core.Location(x, y, 1);
}
function click(f, [id, x, y], option = 1) {
  const tile = tileFor(f, x, y);
  new ObjectActionPacketListener().executeAction(f.player, id, tile.getX(), tile.getY(), option);
}
const kings = (f) => [...core.World.getNpcs()].filter((npc) => npc?.getId?.() === KING && npc.getOwner?.() === f.player);
function corpse(f, id) {
  const area = f.player.getPrivateArea();
  for (let x = 2380; x < 2392; x++) for (let y = 10244; y < 10260; y++) {
    if (core.MapObjects.get(id, tileFor(f, x, y), area)) return [x, y];
  }
  return null;
}
/** All of his damage the player's, as a last hit leaves him. */
function kill(f) {
  const [king] = kings(f);
  king.getCombat().addDamage(f.player, king.getMaxHitpoints());
  king.setHitpoints(0);
  return king;
}
/** Through the crossing to the fight, his attacks off. */
function toFight(t, options) {
  const f = actor(t, options);
  click(f, NORTH_BRIDGE);
  until("the King's fight", () => kings(f)[0]?.getCombat().getTarget() === f.player);
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => false);
  return f;
}
function toCorpse(t, options) {
  const f = toFight(t, options);
  kill(f);
  until("his corpse", () => corpse(f, CORPSE));
  return f;
}

test("under ten kills the bridge only says how many are left", (t) => {
  const f = actor(t, { stage: 18, kills: 7 });
  click(f, NORTH_BRIDGE);
  tick(12);
  assert.deepEqual(f.messages.filter((text) => /troll/i.test(text)), ["You have 3 more trolls to kill before you can kill the Troll King."]);
  f.player.setAttribute(KILLS, 9);
  click(f, NORTH_BRIDGE);
  tick(12);
  assert.equal(f.messages.at(-1), "You have one more troll to kill before you can kill the Troll King.");
  assert.deepEqual(f.at(), NORTH_LANDING);
  assert.equal(f.inLair(), false);
});

test("after ten kills the bridge leads to a private lair where he walks in and fights", (t) => {
  const f = actor(t);
  click(f, NORTH_BRIDGE);
  until("the lair's copy", f.inLair);
  f.mark();
  assert.deepEqual(f.at(), [2385, 10263, 1], "on the bridge");
  assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? true, true);
  until("the King", () => kings(f).length > 0);
  assert.equal(f.now(), 8, "eight ticks after the copy, nine after the arrival at the bridge");
  assert.deepEqual(f.chats, [[8, "What was that!"]]);
  assert.deepEqual(f.cameras, [[8, "move", 2385, 10258, 540, 232, 100], [8, "move", 2385, 10256, 540, 1, 0]], "a cut, then a slow drift");
  const [king] = kings(f);
  assert.deepEqual(f.source(king.getLocation().getX(), king.getLocation().getY()), [2385, 10250]);
  const rows = [];
  until("his first attack", () => { rows.push(f.source(0, king.getLocation().getY())[1]); return king.getCombat().getTarget() === f.player; });
  assert.deepEqual([...new Set(rows)], [10250, 10251, 10252, 10253, 10254], "four tiles north, one a tick");
  assert.equal(f.now(), 13);
  assert.deepEqual(f.cameras.at(-1), [13, "reset"]);
  assert.deepEqual(f.at(), [2385, 10259, 1]);
});

test("his corpse takes his place 5 ticks after his death animation starts, and nothing is given for the kill", (t) => {
  const f = toFight(t);
  const king = kings(f)[0];
  const animate = king.performAnimation.bind(king);
  let died = null;
  t.mock.method(king, "performAnimation", (value) => { if (value.getId() === 5775) died = core.World.getProcessCycle(); animate(value); });
  kill(f);
  until("his corpse", () => corpse(f, CORPSE));
  assert.equal(core.World.getProcessCycle() - died, 5);
  assert.deepEqual(corpse(f, CORPSE), f.source(king.getLocation().getX(), king.getLocation().getY()));
  assert.equal(f.has(HEAD), 0);
  assert.equal(f.stage(), 19);
});

test("Decapitate: a hold on the player, the head after 8 ticks and stage 20", (t) => {
  const f = toCorpse(t);
  const [x, y] = corpse(f, CORPSE);
  click(f, [CORPSE, x, y]);
  until("the reach", () => f.anims.some(([, id]) => id === REACH));
  assert.deepEqual(f.at(), [x + 1, y - 1, 1], "south-east of the corpse");
  const from = f.anims.find(([, id]) => id === REACH)[0];
  assert.deepEqual(f.cameras.slice(-2).map((entry) => entry.slice(1)), [
    ["move", x + 4, y + 3, 600, 232, 100], ["move", x + 1, y + 3, 600, 2, 0],
  ]);
  until("the head held aloft", () => f.anims.some(([, id]) => id === HOLD_ALOFT));
  assert.equal(f.now() - from, 4);
  assert.deepEqual(corpse(f, CORPSE_NO_HEAD), [x, y], "the corpse lost its head");
  assert.equal(corpse(f, CORPSE), null);
  assert.equal(f.has(HEAD), 0);
  until("the head", () => f.has(HEAD) === 1);
  assert.equal(f.now() - from, 8);
  assert.deepEqual(f.cameras.at(-1), [from + 8, "reset"]);
  assert.equal(f.stage(), 20);
  tick(3);
  assert.deepEqual(f.at(), [x, y - 1, 1], "a step west");
});

test("a kill credited to nobody (recoil alone) leaves the corpse too", (t) => {
  const f = toFight(t);
  const [king] = kings(f);
  king.setHitpoints(0);
  until("his corpse", () => corpse(f, CORPSE));
  assert.equal(king.isRegistered(), false);
  assert.equal(f.player.getAttribute(SLAIN), 1);
  click(f, [CORPSE, ...corpse(f, CORPSE)]);
  until("the head", () => f.has(HEAD) === 1);
  assert.equal(f.stage(), 20);
});

test("a full inventory leaves the head on the corpse", (t) => {
  const f = toCorpse(t);
  f.player.getInventory().adds(core.ItemIdentifiers.SHARK, 28);
  click(f, [CORPSE, ...corpse(f, CORPSE)]);
  tick(12);
  assert.equal(f.anims.some(([, id]) => id === REACH), false);
  assert.ok(corpse(f, CORPSE));
  assert.equal(f.stage(), 19);
});

test("back at the bridge after his death: straight to the corpse, which has a head only for a player without one", (t) => {
  const f = actor(t, { slain: true });
  click(f, NORTH_BRIDGE);
  until("the lair's copy", f.inLair);
  tick(6);
  assert.deepEqual(f.at(), [2387, 10254, 1]);
  assert.deepEqual(corpse(f, CORPSE), [2386, 10255], "the Wiki's map pin");
  assert.deepEqual(kings(f), [], "he is not fought again");
  leave(f);

  const owner = actor(t, { slain: true, stage: 20 });
  owner.player.getInventory().adds(HEAD, 1);
  click(owner, NORTH_BRIDGE);
  until("the lair's copy", owner.inLair);
  assert.deepEqual(corpse(owner, CORPSE_NO_HEAD), [2386, 10255]);

  const given = actor(t, { slain: true, stage: 20 });
  given.player.setAttribute("quest.the_fremennik_isles.head-given", 1);
  click(given, NORTH_BRIDGE);
  until("the lair's copy", given.inLair);
  assert.deepEqual(corpse(given, CORPSE_NO_HEAD), [2386, 10255], "Mawnis has it");

  // Stage 20 without the attribute: a save from before the corpse, whose head came with the kill.
  const lost = actor(t, { stage: 20 });
  click(lost, NORTH_BRIDGE);
  until("the lair's copy", lost.inLair);
  tick(6);
  click(lost, [CORPSE, 2386, 10255]);
  until("the head again", () => lost.has(HEAD) === 1);
  assert.equal(lost.stage(), 20);
});

test("both bridges lead out of the lair, and a King left alive starts afresh", (t) => {
  const f = toFight(t);
  click(f, NORTH_BRIDGE_SOUTH_END);
  until("the north side", () => !f.inLair() && f.player.getLocation().getY() === 10264);
  assert.deepEqual(kings(f), []);
  assert.equal(Number(f.player.getAttribute(SLAIN) ?? 0), 0);
  tick(3);
  click(f, NORTH_BRIDGE);
  until("a second King", () => kings(f).length === 1, 60);

  // On the tick after the killing blow: the click runs before the area's process has seen him dying.
  const quick = toFight(t);
  quick.player.moveTo(tileFor(quick, 2385, 10259));
  tick(2);
  kill(quick);
  click(quick, NORTH_BRIDGE_SOUTH_END);
  until("the north side", () => !quick.inLair() && quick.player.getLocation().getY() === 10264);
  assert.equal(quick.player.getAttribute(SLAIN), 1, "the kill counts");

  const east = toFight(t);
  click(east, EAST_BRIDGE_WEST_END);
  until("the east side", () => !east.inLair() && east.player.getLocation().getX() === 2398, 60);
  assert.deepEqual(kings(east), []);
});

test("logging out, dying and teleporting each end the lair", (t) => {
  const out = toFight(t);
  leave(out);
  tick(2);
  const at = out.player.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], NORTH_LANDING, "saved at the bridge");
  assert.deepEqual(kings(out), []);

  // Mid-walk: the runner finishes a walk at logout, which must not put them back in the copy.
  const walking = actor(t);
  click(walking, NORTH_BRIDGE);
  until("the walk over the bridge", () => walking.inLair() && walking.at()[1] < 10263);
  leave(walking);
  tick(2);
  const saved = walking.player.getLocation();
  assert.deepEqual([saved.getX(), saved.getY(), saved.getZ()], NORTH_LANDING, "saved at the bridge, not in the copy");

  const dead = toFight(t);
  dead.player.setSkullTimer(100);
  dead.player.getInventory().adds(core.ItemIdentifiers.SHARK, 5);
  dead.player.appendDeath();
  until("the respawn", () => !dead.inLair());
  tick(3);
  assert.deepEqual(kings(dead), []);
  const grave = dead.player.getAttribute("gravestones:grave");
  assert.deepEqual([grave?.x, grave?.y, grave?.z], NORTH_LANDING, "the grave is outside the copy");

  const away = toFight(t);
  assert.notEqual(core.TeleportHandler.checkReqs(away.player, new core.Location(3213, 3424, 0)), false, "a teleport out works in the fight");
  away.player.moveTo(new core.Location(3213, 3424, 0));
  tick(3);
  assert.equal(away.inLair(), false);
  assert.deepEqual(kings(away), []);
});

test("teleports are refused while the camera is away", (t) => {
  const f = actor(t);
  click(f, NORTH_BRIDGE);
  until("the King", () => kings(f).length > 0);
  assert.equal(core.TeleportHandler.checkReqs(f.player, new core.Location(3213, 3424, 0)), false);
});

test("a finished quest crosses the bridge as a shortcut", (t) => {
  const f = actor(t, { stage: 340 });
  click(f, NORTH_BRIDGE);
  until("the south side", () => f.player.getLocation().getY() === 10259);
  assert.equal(f.inLair(), false);
  assert.deepEqual(kings(f), []);
});
