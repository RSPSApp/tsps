// Run after `yarn build`: node --test tests/player-sdk-watched-bot.test.cjs
//
// Watching a bot (the panel's Watch: controlPlayer, read-only) gives it the viewer's connection. The bot goes on playing: its own
// clicks still reach the server and it still sees the game; only the viewer's clicks do nothing.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

// An open connection that keeps nothing: the viewer is sent the bot's frames.
const openChannel = () => ({ kind: "test", readyState: 1, bufferedAmount: 0, isOpen: () => true, getBufferedAmount: () => 0, onData() {}, onError() {}, onClose() {}, send: () => true, close() {} });

const here = (s) => { const p = s.sdk.client.read.getPlayer(); return [p.x, p.y]; };
const tile = (s) => [s.player.getLocation().getX(), s.player.getLocation().getY()];

test("a watched bot still clicks and still sees; the viewer's clicks do nothing", async (t) => {
  const { ClientConnection } = require("../dist/net/NetworkBuilder");
  const bot = await scenario(t, { at: [3222, 3218, 0], inventory: ["Lobster"], hitpoints: 10, skills: { hitpoints: 50 } });
  const viewer = await scenario(t, { at: [3225, 3218, 0] });
  const connection = new ClientConnection(openChannel());
  connection.bindBotPlayer(viewer.player);
  assert.deepEqual(here(bot), [3222, 3218], "the bot's view is running before anyone watches");

  let released = 0;
  assert.equal(bot.core.controlPlayer(viewer.player, bot.player, () => { released++; }, { readOnly: true }), true);
  await bot.ticks(2);

  bot.sdk.client.write.walk(3222, 3222);
  await bot.ticks(6);
  assert.deepEqual(tile(bot), [3222, 3222], "its walk click was acted on");
  assert.deepEqual(here(bot), [3222, 3222], "and it sees where it is");
  const ate = await bot.run("return sdk.client.actions.eatFood(/lobster/i)", { maxTicks: 10 });
  assert.equal(ate.result?.hpGained > 0, true, `it can eat while watched: ${JSON.stringify(ate.result ?? ate.error)}`);
  assert.equal(bot.sdk.client.read.getInventory().some((item) => /lobster/i.test(item.name)), false, "and it sees the fish gone: its items and windows reach it");
  bot.player.getPacketSender().sendInterface(12); // the bank's window, as a bank chest opens it
  await bot.ticks(1);
  assert.equal(bot.sdk.client.read.isBankOpen(), true, "a window opened while watched is one it sees");

  await connection.dispatch([{ type: "move", worldX: 3222, worldY: 3216, modifierFlags: 0 }]);
  await bot.ticks(4);
  assert.deepEqual(tile(bot), [3222, 3222], "the viewer cannot walk it");

  assert.equal(bot.core.releasePlayerControl(bot.player), true);
  assert.equal(released, 1);
  bot.sdk.client.write.walk(3222, 3219);
  await bot.ticks(6);
  assert.deepEqual(tile(bot), [3222, 3219], "after watching it plays on");
  assert.deepEqual(here(bot), [3222, 3219]);
});

test("equipItem with the bank open wears from the bank's side panel, and the bank stays open", async (t) => {
  const s = await scenario(t, { at: [3222, 3218, 0], inventory: ["Rune scimitar", "Amulet of power"], skills: { attack: 60 } });
  s.sdk.client.read.getPlayer(); // the client's view records from its first read, as a client does from login
  s.player.getBank(0).open();
  await s.ticks(1);
  assert.equal(s.sdk.client.read.isBankOpen(), true);
  for (const name of ["Rune scimitar", "Amulet of power"]) {
    const result = await s.run(`return sdk.client.actions.equipItem(${JSON.stringify(name)})`, { maxTicks: 6 });
    assert.equal(result.result?.success, true, `${name}: ${JSON.stringify(result.result ?? result.error)}`);
  }
  assert.deepEqual(s.sdk.client.read.getEquipment().filter(Boolean).map((item) => item.name).sort(), ["Amulet of power", "Rune scimitar"]);
  assert.equal(s.sdk.client.read.isBankOpen(), true, "never closed for it");
  assert.throws(() => s.sdk.client.write.bankWear(0), /nothing|empty/i, "an empty slot is no click");
});

test("eatFood with the bank open eats from the side panel, and the bank stays open", async (t) => {
  const s = await scenario(t, { at: [3222, 3218, 0], inventory: ["Shark"], hitpoints: 10, skills: { hitpoints: 99 } });
  s.sdk.client.read.getPlayer();
  s.player.getBank(0).open();
  await s.ticks(1);
  assert.equal(s.sdk.client.read.isBankOpen(), true);
  const result = await s.run('return sdk.client.actions.eatFood("Shark")', { maxTicks: 6 });
  assert.equal(result.result?.success, true, JSON.stringify(result.result ?? result.error));
  assert.equal(s.sdk.client.read.countInventoryItems("Shark"), 0, "the shark is eaten");
  assert.equal(s.sdk.client.read.isBankOpen(), true, "never closed for it");
});

test("eatFood with the bank open refuses when the bank hides its inventory options", async (t) => {
  const s = await scenario(t, { at: [3222, 3218, 0], inventory: ["Shark"], hitpoints: 10, skills: { hitpoints: 99 } });
  s.sdk.client.read.getPlayer();
  s.player.getBank(0).open();
  await s.ticks(1);
  const hideId = s.core.CacheDefinitions.getVarbitId("bank_hidesideops");
  s.player.getPacketSender().sendVarbit(hideId, 1);
  await s.ticks(1);
  const result = await s.run('return sdk.client.actions.eatFood("Shark")', { maxTicks: 6 });
  assert.match(result.error ?? "", /Hide inventory options/);
  assert.equal(s.sdk.client.read.countInventoryItems("Shark"), 1);
});

test("unequipItem with the bank open removes from its worn items panel, and the bank stays open", async (t) => {
  const s = await scenario(t, { at: [3222, 3218, 0], equipment: ["Rune scimitar"], skills: { attack: 60 } });
  s.sdk.client.read.getPlayer();
  s.player.getBank(0).open();
  await s.ticks(1);
  assert.equal(s.sdk.client.read.isBankOpen(), true);
  const result = await s.run('return sdk.client.actions.unequipItem("Rune scimitar")', { maxTicks: 6 });
  assert.equal(result.result?.success, true, JSON.stringify(result.result ?? result.error));
  assert.equal(s.sdk.client.read.getEquipment().some((item) => item?.name === "Rune scimitar"), false);
  assert.equal(s.sdk.client.read.countInventoryItems("Rune scimitar"), 1);
  assert.equal(s.sdk.client.read.isBankOpen(), true, "never closed for it");
});

test("withdrawing one item after another takes each from the slot the client shows, gaps and placeholders included", async (t) => {
  const names = ["Rune scimitar", "Amulet of power", "Lobster", "Shark"];
  const s = await scenario(t, { at: [3222, 3218, 0], bank: names });
  s.sdk.client.read.getPlayer(); // the client's view records from its first read, as a client does from login
  s.player.getBank(0).open();
  await s.ticks(1);
  for (const name of names) {
    const result = await s.run(`return sdk.client.actions.withdrawItem(${JSON.stringify(name)}, 1)`, { maxTicks: 6 });
    assert.equal(result.result?.success, true, `${name}: ${JSON.stringify(result.result ?? result.error)}`);
    assert.equal(s.sdk.client.read.countInventoryItems(name), 1, `${name} is what came out`);
  }
  assert.deepEqual(s.sdk.client.read.getInventory().map((item) => item.name).sort(), [...names].sort());
});

test("a wait that starts while the client's scene is being rebuilt waits on, instead of failing on a tile it does not know yet", async (t) => {
  // Watching a bot restarts its frame stream (Player.setSession moves the frame taps), and until the new stream's first player
  // update the client knows no tile of its own, as between login and the first update. Live, a walk then threw
  // "Cannot read properties of null (reading 'x')" in waitForSettle.
  const ClientScene = require("../plugins/player-sdk/client/mirror/ClientScene.PlayerSdk");
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  assert.deepEqual(here(bot), [3222, 3218]);
  const ownTile = ClientScene.ownTile;
  let unknown = 3;
  ClientScene.ownTile = (observer) => (unknown-- > 0 ? null : ownTile(observer));
  t.after(() => { ClientScene.ownTile = ownTile; });
  const walked = await bot.run("sdk.client.write.walk(3222, 3222); return sdk.client.actions.waitForSettle(12, { x: 3222, y: 3222 })", { maxTicks: 14 });
  assert.equal(walked.error ?? null, null, `no error: ${walked.error}`);
  assert.equal(walked.result?.result, "arrived", JSON.stringify(walked.result));
});

test("a prompt the watched bot answers is closed on the viewer's screen too", async (t) => {
  const { ClientConnection } = require("../dist/net/NetworkBuilder");
  const { encodeTriggerOnDialogAbort } = require("../dist/net/protocol/ClientProtocol");
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const viewer = await scenario(t, { at: [3225, 3218, 0] });
  const connection = new ClientConnection(openChannel());
  connection.bindBotPlayer(viewer.player);
  bot.sdk.client.read.getPlayer();
  assert.equal(bot.core.controlPlayer(viewer.player, bot.player, () => {}, { readOnly: true }), true);
  await bot.ticks(2);
  // A prompt as a bank's Withdraw-X opens it: the viewer's client draws the box, the bot answers it.
  let answered = null;
  bot.player.setEnteredAmountAction({ execute: (amount) => { answered = amount; } });
  bot.player.getPacketSender().sendEnterAmountPrompt("Enter amount:");
  const sent = [];
  const session = bot.player.getSession();
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { sent.push(Buffer.from(packet)); return send(packet); };
  assert.equal(bot.sdk.client.read.getPrompt()?.kind, "amount");
  bot.sdk.client.write.countDialog(5);
  await bot.ticks(2);
  assert.equal(bot.sdk.client.read.getPrompt(), null);
  assert.equal(answered, 5, "the bot's answer was taken");
  assert.ok(sent.some((packet) => packet.equals(encodeTriggerOnDialogAbort())), "the viewer is told to close the box (trigger_ondialogabort)");
  bot.core.releasePlayerControl(bot.player);
});

test("Withdraw-X while watched: the box the click opens is closed after the bot types the amount, in the same tick", async (t) => {
  const { ClientConnection } = require("../dist/net/NetworkBuilder");
  const { encodeTriggerOnDialogAbort } = require("../dist/net/protocol/ClientProtocol");
  const bot = await scenario(t, { at: [3222, 3218, 0], bank: [["Lobster", 20]] });
  const viewer = await scenario(t, { at: [3225, 3218, 0] });
  const connection = new ClientConnection(openChannel());
  connection.bindBotPlayer(viewer.player);
  bot.sdk.client.read.getPlayer();
  // Watching starts first (a busy player, its bank open, cannot be taken over), then the bot opens its bank.
  assert.equal(bot.core.controlPlayer(viewer.player, bot.player, () => {}, { readOnly: true }), true);
  bot.player.getBank(0).open();
  await bot.ticks(2);
  // What the viewer is sent, in order: a box opening is "prompt", a close is "abort".
  const sent = [];
  const sender = bot.player.getPacketSender();
  const prompt = sender.sendEnterAmountPrompt.bind(sender);
  sender.sendEnterAmountPrompt = (title) => { sent.push("prompt"); return prompt(title); };
  const session = bot.player.getSession();
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { if (Buffer.from(packet).equals(encodeTriggerOnDialogAbort())) sent.push("abort"); return send(packet); };
  const withdrew = await bot.run(`return sdk.client.actions.withdrawItem("Lobster", 7)`, { maxTicks: 6 });
  assert.equal(withdrew.result?.success, true, JSON.stringify(withdrew.result ?? withdrew.error));
  assert.equal(bot.sdk.client.read.countInventoryItems("Lobster"), 7);
  assert.ok(sent.includes("prompt"), `the click opened the box: ${sent}`);
  assert.equal(sent.at(-1), "abort", `the last word to the viewer closes it: ${sent}`);
  bot.core.releasePlayerControl(bot.player);
});

test("starting to watch a bot does not leave it without a tile: it keeps the scene it had until the new stream has sent its own", async (t) => {
  const { ClientConnection } = require("../dist/net/NetworkBuilder");
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const viewer = await scenario(t, { at: [3225, 3218, 0] });
  const connection = new ClientConnection(openChannel());
  connection.bindBotPlayer(viewer.player);
  assert.deepEqual(here(bot), [3222, 3218]);
  assert.equal(bot.core.controlPlayer(viewer.player, bot.player, () => {}, { readOnly: true }), true);
  // The next tick's reads come before that tick's frames (scripts run before the flush): live, a script then read
  // "Cannot read properties of null (reading 'index')" in getPlayer and "(reading 'x')" in waitForSettle.
  const World = bot.core.World;
  const cycle = World.getProcessCycle;
  World.getProcessCycle = () => cycle.call(World) + 1;
  try {
    assert.deepEqual(here(bot), [3222, 3218], "it still knows where it stands");
  } finally {
    World.getProcessCycle = cycle;
  }
  await bot.ticks(2);
  bot.sdk.client.write.walk(3222, 3220);
  await bot.ticks(4);
  assert.deepEqual(here(bot), [3222, 3220], "and the new stream takes over");
  bot.core.releasePlayerControl(bot.player);
});
