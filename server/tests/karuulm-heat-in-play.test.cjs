// Run after `yarn build`: node --test tests/karuulm-heat-in-play.test.cjs
// Karuulm's hot floor on the real core with every plugin loaded: a real player clicks the rocks out of the entrance
// chamber (the warning, "Proceed regardless?", the burn line; rsprox 227/910513 ticks 12979-13036, Leagues V) and the
// Alchemical door into the Hydra's chamber (Wiki, Alchemical Hydra: the boots are needed there too).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const { WARNING, BURN_MESSAGE } = require("../plugins/areas/KaruulmSlayerDungeon.plugin")._test;
const Lair = require("../plugins/bosses/alchemicalhydra/Lair.AlchemicalHydra");
const ObstacleRunner = require("../plugins/skills/agility/ObstacleRunner.Agility");

const ROCKS = 34544, NORTH_ROCKS = [1311, 10215], PIPE = 34655, DOOR = 34553;
const MESSAGE_BOX_CONTINUE = (229 << 16) | 2;
let core, next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const at of [[1311, 10214], [1346, 10232], [1355, 10258], [1364, 10265]]) core.RegionManager.loadMapFiles(...at);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function player(t, tile, feet = null) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(`karuulm${next++}`);
  p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(...tile));
  for (const skill of [core.Skill.HITPOINTS, core.Skill.AGILITY]) p.getSkillManager().setMaxLevel(skill, 99).setCurrentLevels(skill, 99, false);
  if (feet) p.getEquipment().setItem(core.Equipment.FEET_SLOT, new core.Item(core.ItemIdentifiers[feet], 1));
  assert.equal(core.World.getPlayers().add(p), true);
  p.needsPlacement = false;
  p.spam = [];
  p.said = [];
  const sender = p.getPacketSender(), typed = sender.sendTypedMessage.bind(sender);
  sender.sendTypedMessage = (type, text, ...rest) => { if (type === core.ChatType.SPAM) p.spam.push(text); return typed(type, text, ...rest); };
  const say = p.sendMessage.bind(p);
  p.sendMessage = (text, ...rest) => { p.said.push(text); return say(text, ...rest); };
  t.after(() => { Lair.leaveLair(p); core.World.getPlayers().removes(p); core.TaskManager.cancelTasks(p); });
  return p;
}
const click = (p, id, [x, y]) => new ObjectActionPacketListener().executeAction(p, id, x, y, 1);
/** Each of the next `n` ticks: the lines it sent and the damage taken since the start. */
function timeline(p, n) {
  const start = p.getHitpoints();
  return Array.from({ length: n }, () => {
    const [spam, said] = [p.spam.length, p.said.length];
    core.World.process();
    return { lines: [...p.spam.slice(spam), ...p.said.slice(said)], taken: start - p.getHitpoints() };
  });
}
const ticks = (n, each = () => {}) => { for (let i = 0; i < n; i++) { core.World.process(); each(); } };
const at = (p) => [p.getLocation().getX(), p.getLocation().getY()];
const box = (p) => p.getDialogueManager().getCurrent();
/** The client's resume: a box's continue, or an option by its one-based number. */
const resume = (p, widget, child = -1) => assert.equal(p.getDialogueManager().handleResume(widget, child), true);

test("the rocks out of the entrance chamber warn a player without the boots, and Yes. crosses", (t) => {
  const p = player(t, [1311, 10214, 0]);
  const { StatementDialogue, OptionDialogue } = core;
  const ask = () => {
    click(p, ROCKS, NORTH_ROCKS);
    ticks(3);
    assert.deepEqual(at(p), [1311, 10214], "the crossing waits for the answer");
    assert.ok(box(p) instanceof StatementDialogue);
    assert.equal(box(p).getText(), WARNING.mesbox);
    resume(p, MESSAGE_BOX_CONTINUE);
    assert.equal(box(p).getTitle(), "Proceed regardless?");
    assert.deepEqual(box(p).getOptions(), ["Yes.", "No"]);
  };
  ask();
  resume(p, OptionDialogue.OPTIONS_WIDGET_ID, 2);
  ticks(4);
  assert.deepEqual(at(p), [1311, 10214], "No stays");
  assert.equal(p.getHitpoints(), 99);

  ask();
  resume(p, OptionDialogue.OPTIONS_WIDGET_ID, 1);
  // Recorded: the climb t13004, its line t13006, the burn line t13007 and 4 damage a tick from t13008.
  const log = timeline(p, 6);
  const climb = log.findIndex(({ lines }) => lines.includes("You climb over the rocks."));
  assert.deepEqual(at(p), [1311, 10216]);
  assert.deepEqual(log.slice(climb).map(({ lines, taken }) => [lines.includes(BURN_MESSAGE), taken]).slice(0, 4), [[false, 0], [true, 0], [false, 4], [false, 8]]);
  assert.equal(log[climb].taken, 0, "nothing during the climb");
  ticks(16);
  assert.equal(p.spam.filter((line) => line === BURN_MESSAGE).length, 2, "the burn line at once and 16 ticks on");

  click(p, ROCKS, NORTH_ROCKS);
  ticks(5);
  assert.deepEqual(at(p), [1311, 10214], "the way back in does not warn");
});

test("the pipe out of the entrance chamber warns too (Wiki, Extreme heat), and burns from the tick after the crossing", (t) => {
  const { StatementDialogue, OptionDialogue } = core;
  const p = player(t, [1316, 10213, 0]);
  click(p, PIPE, [1316, 10214]);
  ticks(3);
  assert.deepEqual(at(p), [1316, 10213], "the crossing waits for the answer");
  assert.ok(box(p) instanceof StatementDialogue);
  assert.equal(box(p).getText(), WARNING.mesbox);
  resume(p, MESSAGE_BOX_CONTINUE);
  resume(p, OptionDialogue.OPTIONS_WIDGET_ID, 2);
  ticks(8);
  assert.deepEqual(at(p), [1316, 10213], "No stays");

  click(p, PIPE, [1316, 10214]);
  ticks(1);
  resume(p, MESSAGE_BOX_CONTINUE);
  resume(p, OptionDialogue.OPTIONS_WIDGET_ID, 1);
  let crossing = 0;
  while ((ObstacleRunner.isBusy(p) || crossing === 0) && crossing < 20) { ticks(1); crossing++; }
  assert.deepEqual(at(p), [1346, 10232]);
  assert.equal(p.getHitpoints(), 99, "nothing during the crossing");
  assert.deepEqual(timeline(p, 3).map(({ lines, taken }) => [lines.includes(BURN_MESSAGE), taken]), [[true, 0], [false, 4], [false, 8]]);

  // Back in: no question.
  p.getPacketSender().sendInterfaceRemoval();
  p.setHitpoints(99);
  click(p, PIPE, [1346, 10231]);
  ticks(8);
  assert.deepEqual(at(p), [1316, 10213]);
});

test("each of the three boots and the claimed elite diary skip the question at the rocks and the pipe", (t) => {
  for (const feet of ["BOOTS_OF_STONE", "BOOTS_OF_BRIMSTONE", "GRANITE_BOOTS", null]) {
    for (const [id, from, object, to] of [[ROCKS, [1311, 10214, 0], NORTH_ROCKS, [1311, 10216]], [PIPE, [1316, 10213, 0], [1316, 10214], [1346, 10232]]]) {
      const p = player(t, from, feet);
      if (!feet) p.setAttribute("achievement-diaries:rewards", { kourend: ["easy", "medium", "hard", "elite"] });
      click(p, id, object);
      ticks(10);
      assert.deepEqual(at(p), to, `${feet ?? "diary"} at ${id}`);
      assert.equal(p.getHitpoints(), 99);
    }
  }
});

test("the answer counts only while the player is still at the obstacle", (t) => {
  const { OptionDialogue, Location } = core;
  const places = {
    "another tile": (p) => p.moveTo(new Location(1311, 10190, 0)),
    "another plane": (p) => p.moveTo(new Location(1311, 10214, 1)),
    "another instance": (p) => new (class extends core.PrivateArea {})([new core.Boundary(1303, 1320, 10185, 10220)]).enter(p),
  };
  for (const [name, leave] of Object.entries(places)) for (const question of [false, true]) {
    const p = player(t, [1311, 10214, 0]);
    click(p, ROCKS, NORTH_ROCKS);
    ticks(1);
    if (question) resume(p, MESSAGE_BOX_CONTINUE);
    const asked = box(p);
    assert.ok(asked, name);
    leave(p);
    const where = [...at(p), p.getLocation().getZ()];
    if (box(p) && !question) resume(p, MESSAGE_BOX_CONTINUE);
    if (box(p)) resume(p, OptionDialogue.OPTIONS_WIDGET_ID, 1);
    assert.equal(ObstacleRunner.isBusy(p), false, `${name}: no crossing starts`);
    assert.equal(box(p) ?? null, null, `${name}: the box is gone`);
    ticks(3);
    assert.deepEqual([...at(p), p.getLocation().getZ()], where, name);
  }
});

test("with the boots on, the rocks cross at once", (t) => {
  const p = player(t, [1311, 10214, 0], "BOOTS_OF_STONE");
  click(p, ROCKS, NORTH_ROCKS);
  ticks(5);
  assert.deepEqual(at(p), [1311, 10216]);
  assert.equal(p.getHitpoints(), 99);
});

test("the Hydra's chamber burns 4 a tick without the boots, and not with them", (t) => {
  t.mock.method(Lair.Lair.prototype, "spawnHydra", () => null); // the floor alone
  for (const [feet, damage] of [["DRAGON_BOOTS", 4], ["BOOTS_OF_STONE", 0], ["BOOTS_OF_BRIMSTONE", 0], ["GRANITE_BOOTS", 0]]) {
    const p = player(t, [1354, 10259, 0], feet);
    click(p, DOOR, [1355, 10259]);
    for (let i = 0; i < 5 && !Lair.lairOf(p); i++) ticks(1);
    assert.ok(Lair.lairOf(p), `${feet}: in the chamber`);
    ticks(1);
    const hitpoints = p.getHitpoints(), taken = [];
    ticks(5, () => taken.push(hitpoints - p.getHitpoints()));
    assert.deepEqual(taken, [1, 2, 3, 4, 5].map((tick) => tick * damage), feet);
    assert.equal(p.spam.filter((line) => line === BURN_MESSAGE).length, damage ? 1 : 0, feet);
  }
});

test("the elite diary's claimed reward keeps the chamber's heat off", (t) => {
  t.mock.method(Lair.Lair.prototype, "spawnHydra", () => null);
  const p = player(t, [1354, 10259, 0]);
  p.setAttribute("achievement-diaries:rewards", { kourend: ["easy", "medium", "hard", "elite"] });
  click(p, DOOR, [1355, 10259]);
  for (let i = 0; i < 5 && !Lair.lairOf(p); i++) ticks(1);
  ticks(5);
  assert.ok(Lair.lairOf(p));
  assert.equal(p.getHitpoints(), 99);
});
