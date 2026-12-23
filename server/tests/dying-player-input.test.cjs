// Run after `yarn build`: node --test tests/dying-player-input.test.cjs
// What a player's client sends while they are dying (Player.isInputHeldByDeath, ClientConnection.dispatch), played through
// the real dispatch and the real death: docs/items-kept-on-death.md, "Input while dying".
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { dispatchClientMessages } = require("../dist/net/NetworkBuilder");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");

const LOGS = 1511, KNIFE = 946;
const RUN = 173, ATTACK_STYLE = 43, AUTO_RETALIATE = 172;
const PRAYER_BOOK = 541;

const send = (s, ...packets) => assert.equal(dispatchClientMessages(s.player, packets), true);
const slot = (s, index) => s.player.getInventory().getItems()[index].getId();
const swap = { type: "inventory_move", from: 0, to: 1 };
/** Auto retaliate off, which nothing else refuses to a player without hitpoints. */
const retaliateOff = { type: "varp_transmit", varpId: AUTO_RETALIATE, value: 1 };
const start = (t) => scenario(t, { at: [3222, 3218], inventory: ["Logs", "Knife"], skills: { hitpoints: 50, prayer: 43 } });
const prayerClick = (s, prayer) => {
  const childId = s.core.PrayerHandler.childForPrayer(prayer, s.player);
  return { type: "widget_action", widgetId: (PRAYER_BOOK << 16) | childId, groupId: PRAYER_BOOK, childId, buttonNum: 1 };
};

/** Ticks until the respawn, `each` called before every one. */
async function untilRespawn(s, each = () => {}) {
  let ticks = 0;
  while (s.player.isDyingReturn()) {
    each(ticks);
    await s.ticks(1);
    assert.ok(++ticks < 12, "the death ends");
  }
  return ticks;
}

test("a click on the tick of the killing blow is answered; one on any later tick of the death is not", async (t) => {
  const early = await start(t);
  early.player.setHitpoints(0);
  send(early, retaliateOff);
  await early.ticks(1);
  assert.equal(early.player.autoRetaliateReturn(), false, "the first turn after the blow acts on it");

  const late = await start(t);
  const amounts = [];
  late.player.setHitpoints(0);
  await late.ticks(1);
  const sent = [];
  const refresh = t.mock.method(late.player.getInventory(), "refreshItems");
  while (late.player.isDyingReturn()) {
    late.player.setEnteredAmountAction({ execute: (amount) => amounts.push(amount) });
    send(late, swap, retaliateOff, { type: "move", worldX: 3225, worldY: 3218, modifierFlags: 0 }, { type: "dialogue_amount", amount: 5 });
    const before = refresh.mock.callCount();
    sent.push(late.player.isInputHeldByDeath());
    await late.ticks(1);
    if (!late.player.isDyingReturn()) break;
    assert.equal(slot(late, 0), LOGS);
    assert.equal(refresh.mock.callCount(), before + 1, "the client's own swap is sent back");
    assert.deepEqual(amounts, []);
    assert.equal(late.player.autoRetaliateReturn(), true);
    assert.deepEqual([late.player.getLocation().getX(), late.player.getLocation().getY()], [3222, 3218]);
    assert.ok(sent.length < 12, "the death ends");
  }
  assert.ok(sent.length >= 3);
});

test("prayer and run clicks made while dying act on the tick after the respawn, in their order", async (t) => {
  const s = await start(t);
  const { player } = s;
  const { THICK_SKIN, BURST_OF_STRENGTH } = s.core.PrayerHandler;
  player.setRunning(false);
  player.setHitpoints(0);
  await s.ticks(2);
  send(s, prayerClick(s, THICK_SKIN), { type: "varp_transmit", varpId: RUN, value: 1 });
  await s.ticks(1);
  send(s, prayerClick(s, BURST_OF_STRENGTH), prayerClick(s, THICK_SKIN));
  const state = () => [THICK_SKIN, BURST_OF_STRENGTH].map((prayer) => s.core.PrayerHandler.isActivated(player, prayer) === true).concat(player.isRunningReturn());
  await untilRespawn(s, () => assert.deepEqual(state(), [false, false, false]));
  assert.deepEqual(state(), [false, false, false], "not on the respawn tick");
  await s.ticks(1);
  assert.deepEqual(state(), [false, true, true]);
  await s.ticks(1);
  assert.deepEqual(state(), [false, true, true], "once");
});

test("chat, closing a window and the settings still work while dying; a changed attack style is sent back", async (t) => {
  const s = await start(t);
  const { player } = s;
  player.setHitpoints(0);
  await s.ticks(2);
  assert.equal(player.isInputHeldByDeath(), true);
  const said = t.mock.method(player, "forceChat");
  const closed = [];
  const settings = [];
  t.mock.method(PM, "emitCustomEvent", new Proxy(PM.emitCustomEvent, {
    apply(target, self, [name, event]) {
      if (name === "interface:close" && event.player === player) closed.push(name);
      if (name === "player:widget-action" && event.player === player) settings.push(event.packet.groupId);
      return Reflect.apply(target, self, [name, event]);
    },
  }));
  const config = t.mock.method(player.getPacketSender(), "sendConfig");
  const tab = s.core.CacheDefinitions.getInterfaceId("settings_side"), combat = 593;
  const click = (groupId, childId) => ({ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1 });
  send(s, { type: "chat", text: "still here", messageType: "public" }, { type: "interface_close" }, click(tab, 200), click(combat, 10),
    { type: "varp_transmit", varpId: ATTACK_STYLE, value: 2 });
  await s.ticks(1);
  assert.deepEqual(said.mock.calls.map((call) => call.arguments[0]), ["Still here"]);
  assert.deepEqual(closed, ["interface:close"]);
  assert.deepEqual(settings, [tab], "the settings click is acted on, the combat one is not");
  assert.ok(config.mock.calls.filter((call) => call.arguments[0] === ATTACK_STYLE && call.arguments[1] === 0).length >= 2);
});

test("the player has their input back from the respawn on, after a death that never ends and when content prevents a death", async (t) => {
  const s = await start(t);
  s.player.setHitpoints(0);
  await untilRespawn(s);
  assert.equal(s.player.isInputHeldByDeath(), false);
  const first = slot(s, 0);
  send(s, swap);
  await s.ticks(1);
  assert.equal(slot(s, 1), first);

  const stuck = await start(t);
  t.mock.method(PlayerDeathTask.prototype, "execute", () => {});
  stuck.player.setHitpoints(0);
  let held = 0;
  for (let i = 0; i < 20; i++) {
    await stuck.ticks(1);
    if (stuck.player.isInputHeldByDeath()) held++;
  }
  assert.ok(held > 0 && held < 12, `held ${held} ticks`);
  send(stuck, retaliateOff);
  await stuck.ticks(1);
  assert.equal(stuck.player.autoRetaliateReturn(), false);

  const saved = await start(t);
  const prevent = PM.emitPlayerBeforeDeath;
  t.mock.method(PM, "emitPlayerBeforeDeath", (event) => event.player === saved.player || prevent.call(PM, event));
  saved.player.setHitpoints(0);
  saved.player.setHitpoints(10);
  await saved.ticks(2);
  assert.equal(saved.player.isInputHeldByDeath(), false);
  send(saved, swap);
  await saved.ticks(1);
  assert.equal(slot(saved, 0), KNIFE);
});