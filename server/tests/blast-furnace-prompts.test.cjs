// Real object, NPC and chatbox packets in the furnace room.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { send, widget, AWAY, CLICKS, OTHER_BOXES, readyToTeleport } = require("./helpers/tears-of-guthix-interrupts.cjs");

before(() => h.setup([[1940, 4963], [3222, 3218]], { definitions: true }));
after(h.teardown);

const sender = f => f.player.getPacketSender();
const choose = (f, childIndex) => send(f, { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex });
const amount = (f, amount) => send(f, { type: "dialogue_amount", amount });
const coins = f => f.player.getInventory().getAmount(995);
const coffer = f => h.clickObject(f, 29330, [1946, 4957]);

function smith(t, balance = 0, at = [1945, 4957, 0]) {
  const state = { coffer: balance, ores: { 453: 10 } };
  const f = h.actor(t, { at, attributes: { "blast-furnace": state } });
  f.state = state;
  f.player.getInventory().adds(995, 676598);
  h.ticks(f, 2);
  f.scripts = [];
  const script = sender(f).sendClientScript.bind(sender(f));
  sender(f).sendClientScript = (...args) => {
    f.scripts.push(args);
    return script(...args);
  };
  return f;
}

test("empty coffer, carried balance, deposit receipt and bank click (aaf0f478 t65-81)", async t => {
  const f = smith(t);
  await coffer(f);
  assert.equal(h.shown(f)?.text, "Deposit coins.|Cancel");
  await choose(f, 2);
  assert.equal(sender(f).hasInputPrompt(), false);
  await coffer(f);
  await choose(f, 1);
  assert.deepEqual(f.scripts.find(([id]) => id === 108), [108, "Deposit how much? (676,598 coins)"]);
  await amount(f, 20000);
  assert.equal(coins(f), 656598);
  assert.equal(f.state.coffer, 20000);
  assert.equal(h.shown(f)?.text, "The coffer now contains 20,000 coins.");
  assert.ok(f.scripts.some(([id, arg]) => id === 6665 && arg === 1));
  assert.ok(f.calls.some(c => c.name === "sendSoundEffect" && c.args[0] === 2115));
  assert.ok(f.calls.some(c => c.name === "sendItemOnInterfaces" &&
    c.args[0] === ((193 << 16) | 1) && c.args[1] === 1001 && c.args[2] === 400));
  await h.dispatch(f, { type: "object_option", id: 26707, x: 1948, y: 4956, clickType: 1 });
  assert.equal(sender(f).getChatboxGroupId(), -1);
  for (let i = 0; i < 8 && f.player.getInterfaceId() !== 12; i++) h.tick(f);
  assert.equal(f.player.getInterfaceId(), 12);
});

test("withdraw quotes the remaining coffer balance when selected", async t => {
  const f = smith(t, 30000);
  await coffer(f);
  h.tick(f);
  const balance = f.state.coffer;
  await choose(f, 2);
  assert.deepEqual(f.scripts.find(([id]) => id === 108), [108, `Withdraw how much? (${balance.toLocaleString("en-US")} coins)`]);
  await amount(f, 100);
  assert.equal(coins(f), 676698);
  assert.equal(f.state.coffer, balance - 100);
});
