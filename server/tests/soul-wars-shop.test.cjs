const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const W = require("./helpers/boss-world.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
let core, Common, Rewards, main, group;
before(async () => {
  ({ core } = await W.start([[2211, 2857], [3223, 3218]]));
  Common = require("../plugins/minigames/soulwars/Common.SoulWars");
  Rewards = require("../plugins/minigames/soulwars/Rewards.SoulWars");
  main = Common.component("toplevel_osrs_stretch:mainmodal");
  group = core.CacheDefinitions.getInterfaceId("soul_wars_rewards");
});
after(W.stop);

function trade(p) {
  assert.equal(PluginManager.emitCanShop(p, Rewards.SHOP_ID), false);
  assert.equal(p.getPacketSender().getSubInterfaceAt(main)?.groupId, group);
}
function actor(t, tokens = 300) {
  const p = W.player(t, [2211, 2857]);
  p.setAttribute(Common.FIGURE_ATTRIBUTES.zeal_tokens, tokens);
  trade(p);
  return p;
}
async function click(p, name, slot) {
  await W.click(p, group, Common.component("soul_wars_rewards:" + name) & 65535, slot);
  W.tick();
}
const tokens = p => Common.getVarp(p, "zeal_tokens");
async function amount(p, value) {
  await W.send(p, { type: "dialogue_amount", amount: value });
  W.tick();
}

test("Buy X is answered once and buys the selected quantity for this player", async t => {
  const p = actor(t), other = actor(t);
  await click(p, "other_rewards", 14);
  assert.ok(p.getEnteredAmountAction());
  await amount(p, 4);
  W.tick();
  assert.equal(p.getPacketSender().getVarp(Common.data.rewards.quantityVarp), 4);
  await click(p, "confirm_other", 2);
  assert.equal(tokens(p), 180);
  assert.equal(p.getInventory().getAmount(25342), 4);
  assert.equal(tokens(other), 300);
});

test("reopening the shop forgets experience X", async t => {
  const p = actor(t);
  await click(p, "xp_rewards", 41);
  await amount(p, 10);
  assert.equal(p.getPacketSender().getVarp(Common.data.rewards.xpAmountVarp), 10);
  trade(p);
  await click(p, "confirm_xp", 27);
  assert.equal(tokens(p), 300);
  assert.equal(p.getPacketSender().getVarp(Common.data.rewards.xpAmountVarp), 0);
});

for (const reason of ["remount", "move", "hold", "logout", "busy", "prompt", "shutdown"]) {
  test("stale Buy X and confirm lose ownership on " + reason, async t => {
    const p = actor(t), sender = p.getPacketSender(), replies = [];
    await click(p, "other_rewards", 14);
    assert.ok(p.getEnteredAmountAction());
    if (reason === "remount") sender.sendSubInterface(main, group, 0);
    if (reason === "move") p.moveTo(p.getLocation().clone());
    if (reason === "hold") p.getMovementQueue().setBlockMovement(true).setBlockMovement(false);
    if (reason === "logout") p.onLogout();
    if (reason === "busy") sender.sendConfig(3077, 65536);
    if (reason === "prompt") {
      p.setEnteredAmountAction({ execute: n => replies.push(n) });
      sender.sendEnterAmountPrompt("Replacement");
    }
    if (reason === "shutdown") PluginManager.emitServerShutdown({});
    const replacement = sender.getSubInterfaceAt(main);
    await amount(p, 4);
    await click(p, "confirm_other", 2);
    assert.equal(tokens(p), 300);
    assert.equal(p.getInventory().getAmount(25342), 0);
    if (reason === "remount") assert.equal(sender.getSubInterfaceAt(main), replacement);
    if (reason === "prompt") assert.deepEqual(replies, [4]);
  });
}

for (const type of ["ANCIENT", "LUNAR", "ARCEUUS", "LEVER", "LADDER_UP", "PURO_PURO"]) {
  test("shop retires on " + type + " without writing busy", async t => {
    const p = actor(t), out = p.getPacketSender(), writes = out.getBusyWrites();
    const landing = new core.Location(3223, 3218, 0);
    core.TeleportHandler.teleport(p, landing, core.TeleportType[type], false);
    await click(p, "confirm_other", 2);
    W.tick(14);
    assert.ok(landing.equals(p.getLocation()));
    assert.equal(tokens(p), 300);
    assert.equal(out.getBusyWrites(), writes);
    assert.equal(out.isSubInterfaceOpen(group), false);
  });
}

for (const absent of [false, true]) for (const [name, slot, cost] of [
  ["xp_rewards", 41, 0], ["confirm_xp", 5, 10], ["confirm_imbue", 15, 500],
  ["other_rewards", 14, 0], ["confirm_other", 2, 30],
]) {
  test(name + " queued " + (absent ? "without a mount" : "before reopening"), async t => {
    const p = actor(t, 800), out = p.getPacketSender();
    p.getInventory().adds(11864, 1);
    if (absent) out.sendInterfaceRemoval();
    await W.click(p, group, Common.component("soul_wars_rewards:" + name) & 65535, slot);
    trade(p);
    const replacement = out.getSubInterfaceAt(main);
    W.tick();
    assert.equal(tokens(p), 800);
    assert.equal(p.getInventory().getAmount(25342), 0);
    assert.equal(p.getInventory().getAmount(11864), 1);
    assert.ok(!p.getEnteredAmountAction());
    assert.equal(out.getSubInterfaceAt(main), replacement);
    await click(p, name, slot);
    assert.equal(tokens(p), 800 - cost);
    if (!cost) assert.ok(p.getEnteredAmountAction());
  });
}

test("a saved Buy X callback cannot write into a reopened shop", async t => {
  const p = actor(t);
  await click(p, "other_rewards", 14);
  const stale = p.getEnteredAmountAction();
  trade(p);
  stale.execute(9);
  await click(p, "confirm_other", 2);
  assert.equal(tokens(p), 270);
});
