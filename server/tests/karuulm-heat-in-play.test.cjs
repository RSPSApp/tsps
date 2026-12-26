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

const ROCKS = 34544, NORTH_ROCKS = [1311, 10215], DOOR = 34553;
const MESSAGE_BOX_CONTINUE = (229 << 16) | 2;
let core, next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const at of [[1311, 10214], [1355, 10258], [1364, 10265]]) core.RegionManager.loadMapFiles(...at);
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
  const sender = p.getPacketSender(), typed = sender.sendTypedMessage.bind(sender);
  sender.sendTypedMessage = (type, text, ...rest) => { if (type === core.ChatType.SPAM) p.spam.push(text); return typed(type, text, ...rest); };
  t.after(() => { Lair.leaveLair(p); core.World.getPlayers().removes(p); core.TaskManager.cancelTasks(p); });
  return p;
}
const click = (p, id, [x, y]) => new ObjectActionPacketListener().executeAction(p, id, x, y, 1);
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
  ticks(4);
  assert.deepEqual(at(p), [1311, 10216]);
  const hitpoints = p.getHitpoints();
  assert.ok(hitpoints < 99, "the floor burns");
  ticks(1);
  assert.equal(p.getHitpoints(), hitpoints - 4);
  ticks(16);
  assert.equal(p.spam.filter((line) => line === BURN_MESSAGE).length, 2, "the burn line at once and 16 ticks on");

  click(p, ROCKS, NORTH_ROCKS);
  ticks(5);
  assert.deepEqual(at(p), [1311, 10214], "the way back in does not warn");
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
