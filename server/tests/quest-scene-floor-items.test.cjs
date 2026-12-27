// What becomes of a player's items in a quest scene (plugins/quests/QuestScenes.js): the side tabs are closed in a cutscene,
// and what lands on its floor comes out with the player. Real players, packets, map and ground items.
// From server/: node --test tests/quest-scene-floor-items.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { createQuestScenes } = require("../plugins/quests/QuestScenes");

const COINS = 995, LOGS = 1511, BONES = 526, KITTEN = 1555;
const INVENTORY = 149, INVENTORY_TAB = (161 << 16) | 79;
const EXIT = [2438, 3161, 0], INSIDE = [2440, 3160, 0], ELSEWHERE = [2442, 3158, 0];
let api, Scenes;

before(async () => {
  await h.setup([[2438, 3161]], { definitions: true });
  api = h.PM.createApi("SceneFloorItemsTest");
  Scenes = createQuestScenes(api, {});
});
after(() => h.teardown());

const lying = (f) => h.core.ItemOnGroundManager.ownedBy(f.player.getUsername())
  .map((item) => [item.getItem().getId(), item.getItem().getAmount(), item.getPosition().getX(), item.getPosition().getY(), item.getPrivateArea() !== null]);
const land = (f, id, amount = 1) => h.core.ItemOnGroundManager.registers(f.player, new h.core.Item(id, amount));
/** Ticks with the floor's own pass, which ages what lies there. */
const ticks = (f, count) => { for (let i = 0; i < count; i++) { h.tick(f); h.core.ItemOnGroundManager.process(); } };
const inCopy = (f) => f.player.getPrivateArea?.() != null;

function enter(t, options = {}) {
  const f = h.actor(t, { at: EXIT, ...options });
  f.tabs = { closed: 0, back: 0 };
  const sender = f.player.getPacketSender();
  const close = sender.closeSubInterface.bind(sender), tab = sender.sendTabInterface.bind(sender);
  sender.closeSubInterface = (id, ...rest) => { if (id === INVENTORY_TAB) f.tabs.closed++; return close(id, ...rest); };
  sender.sendTabInterface = (slot, id, ...rest) => { if (id === INVENTORY) f.tabs.back++; return tab(slot, id, ...rest); };
  f.scene = Scenes.open(f.player, "floor-items-test", [[2400, 2480, 3120, 3200, 0]], {},
    { instance: { sourceChunk: [300, 390], size: 13 }, at: INSIDE, exit: EXIT });
  ticks(f, 1);
  return f;
}
const drop = (f, id) => f.connection.dispatch([{ type: "widget_action", widgetId: INVENTORY << 16, groupId: INVENTORY, childId: 0, buttonNum: 7, opId: 7,
  option: "Drop", slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === id), itemId: id }]);

test("a cutscene closes the side tabs once and gives them back with the controls", (t) => {
  const f = enter(t);
  Scenes.controls(f.player, true);
  assert.deepEqual(f.tabs, { closed: 0, back: 0 }, "held, but no cutscene");
  Scenes.controls(f.player, true, true);
  Scenes.controls(f.player, true, true);
  assert.deepEqual(f.tabs, { closed: 1, back: 0 });
  Scenes.end(f.player, false);
  assert.deepEqual(f.tabs, { closed: 1, back: 1 });
});

test("a scene that closes the tabs itself also gives them back itself", (t) => {
  const f = enter(t);
  Scenes.controls(f.player, true, true);
  Scenes.hideTabs(f.player);
  Scenes.end(f.player, false);
  assert.deepEqual(f.tabs, { closed: 1, back: 0 });
  Scenes.restoreTabs(f.player);
  assert.deepEqual(f.tabs, { closed: 1, back: 1 });
});

test("what lands on a cutscene's floor lies at the player's feet once it has let them go", (t) => {
  const f = enter(t);
  Scenes.controls(f.player, true, true);
  land(f, COINS, 50);
  ticks(f, 10);
  Scenes.end(f.player, false);
  assert.deepEqual(lying(f), [[COINS, 50, EXIT[0], EXIT[1], false]]);
  f.player.moveTo(new h.core.Location(...ELSEWHERE));
  ticks(f, 2);
  assert.deepEqual(lying(f), [[COINS, 50, ELSEWHERE[0], ELSEWHERE[1], false]]);
});

test("a logout leaves it at the scene's exit", (t) => {
  const f = enter(t);
  Scenes.controls(f.player, true, true);
  land(f, COINS, 50);
  f.player.getArea().leave(f.player, true);
  assert.deepEqual(lying(f), [[COINS, 50, EXIT[0], EXIT[1], false]]);
});

test("a second copy in the same scene does not take it along", (t) => {
  const f = enter(t);
  Scenes.controls(f.player, true, true);
  land(f, COINS, 50);
  Scenes.swap(f.scene, { sourceChunk: [300, 390], size: 13 }, INSIDE);
  ticks(f, 2);
  assert.equal(inCopy(f), true);
  assert.deepEqual(lying(f), [[COINS, 50, EXIT[0], EXIT[1], false]]);
});

test("the scene's own floor items go with it", (t) => {
  const f = enter(t);
  Scenes.controls(f.player, true, true);
  Scenes.prop(land(f, BONES));
  Scenes.end(f.player, false);
  ticks(f, 2);
  assert.deepEqual(lying(f), []);
});

test("a player who dies in a scene leaves their bones there; what else is theirs on its floor follows them, other bones too", (t) => {
  const f = enter(t);
  Scenes.controls(f.player, true, true);
  land(f, COINS, 50);
  land(f, BONES);
  ticks(f, 1);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  ticks(f, 12);
  const { DEFAULT_LOCATION } = require("../dist/game/GameConstants").GameConstants;
  assert.ok(f.player.getLocation().equals(DEFAULT_LOCATION), "respawned");
  assert.equal(inCopy(f), false);
  const at = [DEFAULT_LOCATION.getX(), DEFAULT_LOCATION.getY(), false];
  assert.deepEqual(lying(f).sort(([a], [b]) => a - b), [[BONES, 1, ...at], [COINS, 50, ...at]]);
});

test("what a player dropped where they could walk goes with the instance, as live's does", async (t) => {
  const f = enter(t, { items: [LOGS] });
  await drop(f, LOGS);
  ticks(f, 1);
  assert.equal(lying(f).length, 1);
  ticks(f, 3);
  Scenes.controls(f.player, true, true);
  ticks(f, 3);
  Scenes.end(f.player, false);
  ticks(f, 2);
  assert.deepEqual(lying(f), []);
});

test("a kitten put down in a scene is still the player's after it", async (t) => {
  const f = enter(t, { items: [KITTEN] });
  await drop(f, KITTEN);
  ticks(f, 2);
  const kitten = f.player.getAttribute("pets:current");
  assert.equal(kitten?.isRegistered(), true);
  Scenes.end(f.player, false);
  ticks(f, 4);
  for (let i = 0; i < 3; i++) h.core.World.process();
  assert.equal(f.player.getAttribute("pets:current")?.isRegistered(), true);
});

test("the Observatory cutscene plays with the tabs closed", async (t) => {
  const f = enter(t);
  Scenes.end(f.player, false);
  f.tabs.closed = f.tabs.back = 0;
  const cutscene = require("../plugins/quests/observatory/Cutscene.ObservatoryQuest")(api, { onSeen() {} });
  cutscene.start(f.player);
  for (let i = 0; i < 30 && !inCopy(f); i++) h.tick(f);
  assert.deepEqual(f.tabs, { closed: 1, back: 0 });
  for (let i = 0; i < 400 && cutscene.active(f.player); i++) {
    if (f.player.getDialogueManager().isActive() && h.shown(f)?.text) await h.continueLine(f);
    else h.tick(f);
  }
  assert.equal(inCopy(f), false);
  assert.ok(f.tabs.back > 0 && f.tabs.back === f.tabs.closed, JSON.stringify(f.tabs));
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});
