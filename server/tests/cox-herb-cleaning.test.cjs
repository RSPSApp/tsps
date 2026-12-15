// Run after `yarn build`: node --test tests/cox-herb-cleaning.test.cjs
// Chambers of Xeric herb cleaning as the rsprox capture shows it (local recording 1000495, rev 227, ticks
// 1950-2058, grimy buchu leaf): each Clean click cleans the clicked herb at once in its own slot, with one of
// the herb-cleaning sounds 3920-3923 and the spam line "You clean the Buchu leaf."; several clicks in one tick
// each clean one, and nothing keeps cleaning afterwards. Real engine: every plugin loaded, a real Player, the
// clicks through ClientConnection.dispatch.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const GRIMY_BUCHU = 20907; // raids_grimy_buchuleaf
const BUCHU = 20908; // raids_buchuleaf
const GRIMY_GOLPAR = 20904; // raids_grimy_golpar
const GOLPAR = 20905; // raids_golpar
const CLEAN_SOUNDS = [3920, 3921, 3922, 3923];
const HOME = [3222, 3218];
let core, next = 9890;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, herblore = 99) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("coxclean" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(HOME[0], HOME[1], 0));
  p.needsPlacement = false;
  for (const skill of core.Skill.values()) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  p.getSkillManager().setMaxLevels(core.Skill.HERBLORE, herblore, false).setCurrentLevels(core.Skill.HERBLORE, herblore, false);
  const c = new ClientConnection(channel);
  c.player = p;
  const spam = [], messages = [], sounds = [];
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendTypedMessage", (type, message) => { if (type === core.ChatType.SPAM) spam.push(message); else messages.push(message); return sender; });
  t.mock.method(sender, "sendMessage", (message) => { messages.push(message); return sender; });
  t.mock.method(sender, "sendSound", (id) => { sounds.push(id); return sender; });
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return { p, c, spam, messages, sounds };
}

const ids = (p) => p.getInventory().getItems().slice(0, 4).map((item) => item?.getId() ?? -1);

async function clean(f, slot) {
  await f.c.dispatch([{ type: "inventory_action", slot, itemId: f.p.getInventory().getItems()[slot].getId(), widgetId: 3214, option: "Clean" }]);
  f.c.processTurnPackets?.();
}

function ticks(n) {
  for (let i = 0; i < n; i++) core.TaskManager.process();
}

test("a Clean click cleans the clicked buchu leaf at once, with a cleaning sound and the captured spam line", async (t) => {
  const f = actor(t);
  for (let slot = 0; slot < 3; slot++) f.p.getInventory().setItem(slot, new core.Item(GRIMY_BUCHU, 1));
  const xp = f.p.getSkillManager().getExperience(core.Skill.HERBLORE);
  await clean(f, 2);
  assert.deepEqual(ids(f.p), [GRIMY_BUCHU, GRIMY_BUCHU, BUCHU, -1], "the clicked slot, not the first grimy one");
  assert.deepEqual(f.spam, ["You clean the Buchu leaf."]);
  assert.equal(f.sounds.length, 1);
  assert.ok(CLEAN_SOUNDS.includes(f.sounds[0]), `sound ${f.sounds[0]}`);
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.HERBLORE) - xp, 2, "Wiki: 2 XP a buchu leaf");
  ticks(8);
  assert.deepEqual(ids(f.p), [GRIMY_BUCHU, GRIMY_BUCHU, BUCHU, -1], "nothing cleans on its own afterwards");
  assert.equal(f.spam.length, 1);
});

test("several clicks in one tick each clean their own herb", async (t) => {
  const f = actor(t);
  for (let slot = 0; slot < 4; slot++) f.p.getInventory().setItem(slot, new core.Item(GRIMY_BUCHU, 1));
  await clean(f, 0);
  await clean(f, 3);
  await clean(f, 1);
  assert.deepEqual(ids(f.p), [BUCHU, BUCHU, GRIMY_BUCHU, BUCHU]);
  assert.deepEqual(f.spam, Array(3).fill("You clean the Buchu leaf."));
  assert.equal(f.sounds.length, 3);
  assert.ok(f.sounds.every((id) => CLEAN_SOUNDS.includes(id)), f.sounds.join(","));
});

test("golpar names its clean herb too, and a level below 47 cleans nothing", async (t) => {
  const low = actor(t, 46);
  low.p.getInventory().setItem(0, new core.Item(GRIMY_GOLPAR, 1));
  await clean(low, 0);
  assert.deepEqual(ids(low.p), [GRIMY_GOLPAR, -1, -1, -1]);
  assert.deepEqual(low.spam, []);
  assert.deepEqual(low.sounds, []);
  const f = actor(t);
  f.p.getInventory().setItem(0, new core.Item(GRIMY_GOLPAR, 1));
  await clean(f, 0);
  assert.deepEqual(ids(f.p), [GOLPAR, -1, -1, -1]);
  assert.deepEqual(f.spam, [`You clean the ${core.ItemDefinition.forId(GOLPAR).getName()}.`]);
});

test("a Clean click stops a running raid action, as any inventory click interrupts", async (t) => {
  const Shared = require("../plugins/minigames/cox/Shared.ChambersOfXeric");
  const f = actor(t);
  f.p.getInventory().setItem(0, new core.Item(GRIMY_BUCHU, 1));
  let steps = 0;
  Shared.action(f.p, { first: 1, interval: 1, step: () => { steps++; return steps < 10; } });
  ticks(1);
  assert.equal(steps, 1, "the action runs before the click");
  await clean(f, 0);
  ticks(5);
  assert.equal(steps, 1, "the click stopped it");
  assert.deepEqual(ids(f.p), [BUCHU, -1, -1, -1]);
});
