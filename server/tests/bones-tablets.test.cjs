// Run after `yarn build`: node --test tests/bones-tablets.test.cjs
// Break on a Bones to bananas (8014) or Bones to peaches (8015) tablet (issue 8074).
// rsprox_transcripts/229/02804.txt: with no bones, "You aren't holding any bones!" and the tablet stays; with bones,
// one tablet goes and every bone becomes one fruit in the first free slots (the tablet's too), animation 722, spotanim
// 141, synth sounds 979 (delay 14) and 114, no message. Wiki: no level, runes, unlock or experience. Real engine:
// every plugin loaded, real Players, the tablets' handlers through PluginManager.emitItemAction.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, next = 9800;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const LUMBRIDGE = [3222, 3218, 0];
const BANANAS_TABLET = 8014;
const PEACHES_TABLET = 8015;
const BANANA = 1963;
const PEACH = 6883;
const BONES = 526;
const BIG_BONES = 532;
const COINS = 995;

function actor(t, items) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("tablet" + p.getIndex()); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  core.RegionManager.loadMapFiles(LUMBRIDGE[0], LUMBRIDGE[1]);
  p.setLocation(new core.Location(...LUMBRIDGE)); p.needsPlacement = false;
  t.after(() => { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); core.TaskManager.cancelTasks(p); p.setRegistered(false); });
  for (const [id, amount] of items) p.getInventory().add(new core.Item(id, amount), false);
  const messages = [], animations = [], graphics = [], sounds = [], xp = [], events = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (m) => { messages.push(m); return p.getPacketSender(); });
  t.mock.method(p.getPacketSender(), "sendSoundEffect", (...args) => { sounds.push([args[0], args[2]]); return p.getPacketSender(); });
  t.mock.method(p, "performAnimation", (a) => { animations.push(a.getId()); });
  t.mock.method(p, "performGraphic", (g) => { graphics.push([g.getId(), g.getHeight?.() ?? g.height]); });
  t.mock.method(p.getSkillManager(), "addExperiences", (...args) => { xp.push(args); return p.getSkillManager(); });
  t.mock.method(PM, "emitCustomEvent", (name, payload) => { events.push(name); });
  return { p, messages, animations, graphics, sounds, xp, events };
}

function breakTablet(f, itemId) {
  const slot = f.p.getInventory().getSlotForItemId(itemId);
  const clickType = (core.CacheDefinitions.getItem(itemId).inventoryActions ?? []).indexOf("Break") + 1;
  assert.ok(clickType > 0, "the cache's Break option");
  const event = { player: f.p, itemId, slot, item: f.p.getInventory().getItems()[slot], option: "Break", clickType, handled: false };
  PM.emitItemAction(event);
  return event;
}

const slots = (f) => f.p.getInventory().getItems().slice(0, 8).map((item) => (item && item.getId() >= 0 ? item.getId() : -1));

test("Bones to bananas: one tablet, every bone one banana in the first free slots, the capture's effects, no XP", (t) => {
  const f = actor(t, [[COINS, 100], [BANANAS_TABLET, 1], [BONES, 1], [BIG_BONES, 1], [BONES, 1]]);
  const event = breakTablet(f, BANANAS_TABLET);
  assert.equal(event.handled, true);
  assert.deepEqual(slots(f), [COINS, BANANA, BANANA, BANANA, -1, -1, -1, -1], "the tablet's slot first, as captured");
  assert.deepEqual(f.messages, []);
  assert.deepEqual(f.animations, [722]);
  assert.deepEqual(f.graphics, [[141, 92]]);
  assert.deepEqual(f.sounds, [[979, 14], [114, 0]]);
  assert.deepEqual(f.xp, []);
});

test("Bones to peaches: needs no Magic level, runes or Arena unlock; a stack keeps the rest", (t) => {
  const f = actor(t, [[PEACHES_TABLET, 3], [BIG_BONES, 1], [BIG_BONES, 1]]);
  const event = breakTablet(f, PEACHES_TABLET);
  assert.equal(event.handled, true);
  assert.equal(f.p.getInventory().getAmount(PEACHES_TABLET), 2);
  assert.equal(f.p.getInventory().getAmount(PEACH), 2);
  assert.equal(f.p.getInventory().getAmount(BIG_BONES), 0);
  assert.deepEqual(f.messages, []);
  assert.ok(!f.events.includes("magic:spell-effect-succeeded"), "not the Lumbridge & Draynor Diary task (Wiki)");
});

test("no bones: the captured refusal and the tablet stays", (t) => {
  for (const tablet of [BANANAS_TABLET, PEACHES_TABLET]) {
    const f = actor(t, [[tablet, 1], [COINS, 5]]);
    const event = breakTablet(f, tablet);
    assert.equal(event.handled, true);
    assert.deepEqual(f.messages, ["You aren't holding any bones!"]);
    assert.equal(f.p.getInventory().getAmount(tablet), 1);
    assert.deepEqual(f.animations, []);
  }
});
