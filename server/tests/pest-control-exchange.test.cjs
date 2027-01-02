"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("./helpers/isolated-plugin-runtime.cjs")("pest-exchange");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const Rewards = require("../plugins/minigames/pestcontrol/Rewards.PestControl");
const MAIN = (161 << 16) | 16;
const CHAT = (162 << 16) | 568;
const confirm = (slot = 31, buttonNum = 1) => ({
  type: "widget_action", widgetId: Rewards.CONFIRM_UID, groupId: 243, childId: 6, slot, buttonNum,
});
// IF_BUTTON1 (23): component, slot, item. 0xffff is the client's "none".
const confirmFrame = slot => {
  const frame = Buffer.alloc(9);
  frame[0] = 23;
  frame.writeInt32BE(Rewards.CONFIRM_UID, 1);
  frame.writeUInt16BE(slot, 5);
  frame.writeUInt16BE(0xffff, 7);
  return frame;
};
const LAST = points => `<br><col=7f0000>Remaining Void Knight Commendation Points: ${points}</col>`;
const next = () => ({ type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 });
const pressContinue = { type: "widget_action", widgetId: (229 << 16) | 4, groupId: 229, childId: 4, buttonNum: 1 };
let core, serial = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  // Keep the real gameplay hooks without opening the administration socket.
  const config = require("../dist/game/definition/WorldDefinition");
  const read = config.readWorldConfig;
  const noAdmin = mock.method(config, "readWorldConfig", (...args) => {
    const world = read(...args);
    return { ...world, plugins: { ...world.plugins, WorldAdmin: false } };
  });
  try { PM.loadFromDirectory(path.resolve(__dirname, "../plugins")); }
  finally { noAdmin.mock.restore(); }
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function setup(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", connected: true, isOpen: () => true,
    send: () => true, close() {}, disconnect() {}, onData() {}, onError() {}, onClose() {} };
  const client = new ClientConnection(channel);
  const player = client.player = new Player(new PlayerSession(channel));
  player.setRegistered(true);
  player.setIndex(9100 + ++serial);
  player.setUsername("exchange" + serial);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(2662, 2652, 0));
  player.setAttribute(Rewards.POINTS_ATTRIBUTE, 28);
  const sender = player.getPacketSender();
  const npc = core.NPC.create(1758, new core.Location(2661, 2652, 0));
  function open() {
    assert.ok(PM.emitNpcInteraction({ player, npc, npcId: npc.getId(), definition: npc.getDefinition(),
      clickType: 3, handled: false }));
    assert.equal(sender.getSubInterfaceAt(MAIN)?.groupId, 243);
  }
  async function send(...packets) {
    await client.dispatch(packets);
    client.processTurnPackets();
  }
  t.after(() => {
    sender.sendInterfaceRemoval();
    core.TaskManager.cancelTasks(player);
    player.setRegistered(false);
  });
  return { player, client, sender, open, send, channel };
}

test("cache 2286 prices every Confirm slot, including the ten-point seal", () => {
  const costs = core.CacheDefinitions.getEnumValues(2286);
  const rewards = Rewards._test.buildRewards();
  assert.equal(rewards.length, 32);
  rewards.forEach(({ points }, slot) => assert.equal(points, costs.get(slot), "slot " + slot));
});

test("da2b210f t37/51: one seal, one sound, 18 points and a receipt in place of Exchange", async t => {
  const { player, sender, open, send } = setup(t);
  player.setAttribute("collection-log:notifications", 3);
  const messages = t.mock.method(sender, "sendMessage");
  const mounts = t.mock.method(sender, "sendSubInterface");
  const sound = t.mock.method(sender, "sendSoundEffect");
  const scripts = t.mock.method(sender, "sendInterfaceScript");
  const config = t.mock.method(sender, "sendConfig");
  open();
  assert.ok(scripts.mock.calls.some(c => c.arguments[0] === 2524 && c.arguments[1].join() === "-1,-1"));
  await send(confirm(), confirm());
  assert.equal(player.getInventory().getAmount(11666), 1);
  assert.equal(Rewards.getPoints(player), 18);
  assert.equal(sender.getSubInterfaceAt(MAIN), undefined);
  assert.equal(sender.getSubInterfaceAt(CHAT)?.groupId, 229);
  assert.equal(player.getDialogueManager().getCurrent().getText(),
    "The Void Knight has given you a Void Knight Seal.<br><col=7f0000>Remaining Void Knight Commendation Points: 18</col>");
  assert.equal(player.getAttribute("clog.items")[11666], 1);
  assert.ok(messages.mock.calls.some(c => /^New item added to your collection log: .*Void seal/i.test(c.arguments[0])));
  assert.ok(mounts.mock.calls.some(c => c.arguments[1] === 660));
  assert.ok(scripts.mock.calls.some(c => c.arguments[0] === 3343 && c.arguments[1][0] === "Collection Log"));
  assert.deepEqual(sound.mock.calls.map(c => c.arguments[0]), [1374]);
  assert.deepEqual(config.mock.calls.filter(c => c.arguments[0] === 261).map(c => c.arguments[1]), [28, 18], "one balance per step");
  await send({ type: "widget_action", widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1 });
  assert.equal(sender.getChatboxGroupId(), 229);
  sound.mock.resetCalls();
  scripts.mock.resetCalls();
  await send(next());
  assert.equal(sender.getChatboxGroupId(), -1);
  assert.equal(sender.getSubInterfaceAt(MAIN)?.groupId, 243, "Continue brings the shop back (rsprox.net 4011 t1749)");
  assert.ok(scripts.mock.calls.some(c => c.arguments[0] === 2524 && c.arguments[1].join() === "-1,-1"));
  await send(confirm());
  assert.equal(Rewards.getPoints(player), 8);
  assert.equal(player.getAttribute("clog.items")[11666], 2);
  assert.deepEqual(sound.mock.calls.map(c => c.arguments[0]), [1374]);
});

for (const [slot, price] of [1, 10, 100].entries()) {
  test("capped Attack keeps all points on Confirm at price " + price, async t => {
    const { player, open, send } = setup(t);
    const skills = player.getSkillManager();
    skills.setMaxLevels(core.Skill.ATTACK, 99, false);
    skills.setExperiences(core.Skill.ATTACK, 200000000, false);
    player.setAttribute(Rewards.POINTS_ATTRIBUTE, 100);
    open();
    await send(confirm(slot));
    assert.equal(skills.getExperience(core.Skill.ATTACK), 200000000);
    assert.equal(Rewards.getPoints(player), 100);
  });
}

// Recorded: 0 (rsprox.net 4011 t17), 18 (4004 t3541), 23 (4011 t759), 27 (4013 t1108), 28 (read by the reviewer of
// the pull request), 31 (da2b210f t51, 4011 t1746). The other rows' words are inferred from those.
const XP_ROWS = [["Attack", 560], ["Strength", 560], ["Defence", 560], ["Ranged", 512], ["Magic", 512], ["Hitpoints", 560], ["Prayer", 288]];
const RECEIPTS = [
  ...XP_ROWS.flatMap(([skill, xp]) => [xp, Math.floor(xp * 10.1), xp * 110].map(amount => `granted you ${amount.toLocaleString("en-US")} ${skill} XP`)),
  ...["a herb pack", "a mineral pack", "a seed pack", "a Void Knight Mace", "a Void Knight Top", "Void Knight Robes", "Void Knight Gloves",
    "a Void Knight Mage Helm", "a Void Knight Ranger Helm", "a Void Knight Melee Helm", "a Void Knight Seal"].map(name => "given you " + name),
];
for (const type of ["dialogue_continue", "widget_action"]) {
  test("every reward closes the shop, plays 1374 and shows its receipt; " + type + " reopens the shop", async t => {
    const { player, sender, open, send } = setup(t);
    for (const skill of core.Skill.values()) {
      player.getSkillManager().setMaxLevels(skill, 99, false);
      player.getSkillManager().setCurrentLevel(skill, 99, false);
    }
    const sound = t.mock.method(sender, "sendSoundEffect");
    const flags = t.mock.method(sender, "sendInterfaceFlagsRange");
    const rewards = Rewards._test.buildRewards();
    player.setAttribute(Rewards.POINTS_ATTRIBUTE, 4000);
    open();
    for (const [slot, words] of RECEIPTS.entries()) {
      player.getInventory().resetItems();
      const left = Rewards.getPoints(player) - rewards[slot].points;
      sound.mock.resetCalls();
      await send(confirm(slot), confirm(slot));
      assert.equal(Rewards.getPoints(player), left, "slot " + slot);
      assert.equal(sender.getSubInterfaceAt(MAIN), undefined);
      assert.equal(sender.getChatboxGroupId(), 229);
      assert.equal(player.getDialogueManager().getCurrent().getText(), `The Void Knight has ${words}.${LAST(left)}`);
      assert.deepEqual(sound.mock.calls.map(c => c.arguments[0]), [1374]);
      flags.mock.resetCalls();
      await send(type === "widget_action" ? pressContinue : next());
      assert.equal(sender.getChatboxGroupId(), -1);
      assert.equal(sender.getSubInterfaceAt(MAIN)?.groupId, 243);
      assert.deepEqual(flags.mock.calls.map(c => c.arguments), [[Rewards.CONFIRM_UID, 0, 31, 2]]);
    }
  });
}

test("the receipt names the XP that fits under 200 million", async t => {
  const { player, open, send } = setup(t);
  const skills = player.getSkillManager();
  skills.setMaxLevels(core.Skill.ATTACK, 99, false);
  skills.setExperiences(core.Skill.ATTACK, 199999990, false);
  open();
  await send(confirm(0));
  assert.equal(skills.getExperience(core.Skill.ATTACK), 200000000);
  assert.equal(player.getDialogueManager().getCurrent().getText(), "The Void Knight has granted you 10 Attack XP." + LAST(27));
});

for (const [name, slot, free, text] of [
  ["a seed pack with no free slot (rsprox.net 4011 t523)", 23, 0, "You need at least 3 empty inventory slots to take a seed pack."],
  ["a seed pack with one free slot", 23, 1, "You need at least 3 empty inventory slots to take a seed pack."],
  ["a seed pack with two free slots", 23, 2, "You need at least 3 empty inventory slots to take a seed pack."],
  ["a seal with a full pack (rsprox.net 4011 t1632)", 31, 0, "You didn't have enough free space to carry it."],
]) {
  test("refused in a box: " + name, async t => {
    const { player, sender, open, send } = setup(t);
    const inventory = player.getInventory();
    player.getSkillManager().setCurrentLevel(core.Skill.FARMING, 50, false);
    // Every seed the table can give is held already where that fits, so only the slot rule can refuse the pack.
    const held = Rewards._test.seedTable().map(([id]) => id);
    for (let i = 0; i < 28 - free; i++) inventory.adds(held[i] ?? core.ItemIdentifiers.BRONZE_DAGGER, 1);
    assert.equal(inventory.getFreeSlots(), free);
    const before = inventory.getCopiedItems().map(item => [item.getId(), item.getAmount()]);
    const sound = t.mock.method(sender, "sendSoundEffect");
    open();
    for (let i = 0; i < 20; i++) {
      const roll = t.mock.method(Math, "random", () => 0.5);
      await send(confirm(slot));
      assert.equal(roll.mock.callCount(), 0, "nothing is rolled before the refusal");
      roll.mock.restore();
      assert.equal(sender.getSubInterfaceAt(MAIN), undefined);
      assert.equal(sender.getChatboxGroupId(), 229);
      assert.equal(player.getDialogueManager().getCurrent().getText(), text);
      await send(next());
      assert.equal(sender.getSubInterfaceAt(MAIN)?.groupId, 243, "4011 t526 and t1634");
    }
    assert.equal(Rewards.getPoints(player), 28);
    assert.deepEqual(inventory.getCopiedItems().map(item => [item.getId(), item.getAmount()]), before);
    assert.deepEqual(sound.mock.calls.map(c => c.arguments[0]), []);
  });
}

test("three free slots are enough for a seed pack (rsprox.net 4011 t759)", async t => {
  const { player, open, send } = setup(t);
  player.getSkillManager().setCurrentLevel(core.Skill.FARMING, 50, false);
  for (let i = 0; i < 25; i++) player.getInventory().adds(core.ItemIdentifiers.BRONZE_DAGGER, 1);
  open();
  await send(confirm(23));
  assert.equal(Rewards.getPoints(player), 13);
  assert.ok(player.getInventory().getFreeSlots() < 3);
});

test("a second Continue for the same receipt answers nothing and keeps the reopened shop", async t => {
  const { player, client, sender, open, send } = setup(t);
  open();
  await send(confirm());
  await client.dispatch([next(), pressContinue, next()]);
  client.processTurnPackets();
  const shop = sender.getSubInterfaceAt(MAIN);
  assert.equal(shop?.groupId, 243);
  await send(next(), pressContinue);
  assert.equal(sender.getSubInterfaceAt(MAIN), shop);
  await send(confirm());
  assert.equal(Rewards.getPoints(player), 8);
});

test("a level gained from an XP reward waits for the receipt and the reopened shop", async t => {
  const { player, sender, open, send } = setup(t);
  const skills = player.getSkillManager();
  skills.setMaxLevels(core.Skill.ATTACK, 25, false);
  skills.setExperiences(core.Skill.ATTACK, 7842, false);
  player.setAttribute(Rewards.POINTS_ATTRIBUTE, 200);
  const messages = t.mock.method(sender, "sendMessage");
  const levels = () => messages.mock.calls.filter(c => /advanced your Attack level/.test(c.arguments[0])).length;
  open();
  await send(confirm(2));
  assert.equal(skills.getMaxLevel(core.Skill.ATTACK), 28);
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  assert.equal(sender.getChatboxGroupId(), 229);
  await send(next());
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  assert.equal(sender.getSubInterfaceAt(MAIN)?.groupId, 243, "the level-up does not close the shop");
  assert.equal(levels(), 0);
  await send(confirm(2));
  assert.equal(Rewards.getPoints(player), 0);
  await send(next());
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  sender.sendInterfaceRemoval();
  core.TaskManager.process();
  assert.equal(levels(), 2, "both are announced once the shop is closed");
  assert.equal(sender.getChatboxGroupId(), 233);
});

test("logging out with the receipt open keeps the purchase and reopens nothing", async t => {
  const { player, sender, open, send } = setup(t);
  open();
  await send(confirm());
  player.onLogout();
  assert.equal(sender.getChatboxGroupId(), -1);
  await send(next(), pressContinue);
  assert.equal(sender.getSubInterfaceAt(MAIN), undefined);
  assert.equal(Rewards.getPoints(player), 18);
  assert.equal(player.getInventory().getAmount(11666), 1);
});

test("dying with the receipt open closes it, and a late Continue reopens nothing", async t => {
  const { player, sender, open, send } = setup(t);
  open();
  await send(confirm());
  player.setHitpoints(0);
  player.appendDeath();
  for (let i = 0; i < 10; i++) {
    core.TaskManager.process();
    await send(next(), pressContinue);
    assert.equal(sender.getChatboxGroupId(), -1, "tick " + i);
    assert.equal(sender.getSubInterfaceAt(MAIN), undefined, "tick " + i);
  }
  assert.ok(player.getHitpoints() > 0, "respawned");
  assert.equal(Rewards.getPoints(player), 18);
});

test("unlocked Attack receives bulk XP for ten points through Confirm", async t => {
  const { player, open, send } = setup(t);
  const skills = player.getSkillManager();
  skills.setMaxLevels(core.Skill.ATTACK, 25, false);
  skills.setExperiences(core.Skill.ATTACK, 7842, false);
  open();
  await send(confirm(1));
  assert.ok(skills.getExperience(core.Skill.ATTACK) > 7842);
  assert.equal(Rewards.getPoints(player), 18);
});

test("Confirm without a reward's slot spends nothing and leaves the shop selling", async t => {
  const { player, open, send } = setup(t);
  open();
  await send(...decodeClientPackets(confirmFrame(0xffff)), confirm(32), confirm(-1));
  assert.equal(Rewards.getPoints(player), 28);
  await send(...decodeClientPackets(confirmFrame(31)));
  assert.equal(Rewards.getPoints(player), 18);
  assert.equal(player.getInventory().getAmount(11666), 1);
});

for (const [reason, interrupt] of Object.entries({
  "another window": ({ sender }) => sender.sendInterface(628),
  "a bank": ({ sender }) => sender.sendInterface(12),
  "closing the shop": ({ sender }) => sender.sendInterfaceRemoval(),
})) {
  test("a queued purchase yields to " + reason, async t => {
    const fixture = setup(t);
    const { player, client, open, sender } = fixture;
    open();
    await client.dispatch(decodeClientPackets(confirmFrame(31)));
    interrupt(fixture);
    const current = sender.getSubInterfaceAt(MAIN);
    client.processTurnPackets();
    assert.equal(Rewards.getPoints(player), 28);
    assert.equal(player.getInventory().getAmount(11666), 0);
    assert.equal(sender.getSubInterfaceAt(MAIN), current);
  });
}

// The shop is still on screen in each of these, so Confirm must still sell, as it did before the receipt.
for (const [reason, happen] of Object.entries({
  "another feature's late busy reset": ({ sender }) => sender.sendVarbit(12393, 0),
  "a server stop that was called off": async () => {
    const { Server } = require("../dist/Server");
    await new Promise(resolve => Server.shutdown("pest exchange test", {
      afterPersist() { throw new Error("called off"); }, onCancelled: resolve,
    }));
    assert.equal(Server.isShuttingDown(), false);
  },
})) {
  test("an open shop still sells after " + reason, async t => {
    const fixture = setup(t);
    const { player, open, send, sender } = fixture;
    open();
    await happen(fixture);
    assert.equal(sender.getSubInterfaceAt(MAIN)?.groupId, 243);
    await send(...decodeClientPackets(confirmFrame(31)));
    assert.equal(Rewards.getPoints(player), 18);
    assert.equal(player.getInventory().getAmount(11666), 1);
    assert.equal(sender.getChatboxGroupId(), 229);
  });
}

for (const type of ["dialogue_continue", "widget_action"]) {
  test(type + " cannot answer a redrawn receipt or an unrelated replacement", async t => {
    const { player, client, sender, open, send } = setup(t);
    const reply = () => type === "dialogue_continue" ? next()
      : { type, widgetId: (229 << 16) | 4, groupId: 229, childId: 4, buttonNum: 1 };
    open();
    await send(confirm());
    const manager = player.getDialogueManager();
    assert.equal(sender.getChatboxGroupId(), 229);
    await client.dispatch([reply()]);
    manager.refreshCurrent();
    PM.emitCustomEvent("gameframe:ready", { player });
    const redraw = sender.getSubInterfaceAt(CHAT);
    assert.ok(redraw);
    client.processTurnPackets();
    assert.equal(sender.getSubInterfaceAt(CHAT), redraw);
    await client.dispatch([reply()]);
    manager.startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, "Replacement")));
    client.processTurnPackets();
    assert.equal(manager.getCurrent()?.getText(), "Replacement");
    await send(next());
    assert.equal(sender.getChatboxGroupId(), -1);
  });
}

test("a receipt closes without removing a newer main window", async t => {
  const { sender, open, send } = setup(t);
  open();
  await send(confirm());
  assert.equal(sender.getChatboxGroupId(), 229);
  sender.sendInterface(628);
  const replacement = sender.getSubInterfaceAt(MAIN);
  await send(pressContinue);
  assert.equal(sender.getSubInterfaceAt(MAIN), replacement);
  assert.equal(sender.getChatboxGroupId(), -1);
});

test("a mineral pack cannot overflow one stack and still spend points", async t => {
  const { player, open, send } = setup(t);
  const inventory = player.getInventory();
  const coal = core.ItemDefinition.forId(core.ItemIdentifiers.COAL).getNoteId();
  player.getSkillManager().setCurrentLevel(core.Skill.MINING, 50, false);
  inventory.adds(coal, 0x7fffffff - 24);
  open();
  await send(confirm(22));
  assert.equal(Rewards.getPoints(player), 28);
  assert.equal(inventory.getAmount(coal), 0x7fffffff - 24);
  assert.equal(inventory.getFreeSlots(), 27);
});

for (const type of ["dialogue_continue", "widget_action"]) {
  test(type + " leaves native option replies to core after a receipt", async t => {
    const { player, open, send, client } = setup(t);
    open();
    await send(confirm());
    assert.equal(player.getPacketSender().getChatboxGroupId(), 229);
    const manager = player.getDialogueManager();
    const answers = [];
    const menu = name => manager.startDialogues(new core.DialogueChainBuilder().add(
      new core.OptionDialogue(0, { executeOption: () => answers.push(name) }, "Yes", "No")));
    const widgetId = core.OptionDialogue.OPTIONS_WIDGET_ID;
    const reply = () => type === "dialogue_continue" ? { type, widgetId, childIndex: 1 }
      : { type, widgetId, groupId: 219, childId: 1, slot: 1, buttonNum: 1 };
    menu("first");
    await client.dispatch([reply()]);
    menu("second");
    const emit = t.mock.method(PM, "emitCustomEvent");
    client.processTurnPackets();
    assert.deepEqual(answers, []);
    await send(reply());
    assert.deepEqual(answers, ["second"]);
    const inputs = emit.mock.calls.filter(c => c.arguments[0] === "player:input");
    assert.deepEqual(inputs.map(c => c.arguments[1].handled), [false, false]);
  });
}

test("a seed pack reserves all three rolls on the same stack", async t => {
  const { player, open, send } = setup(t);
  const inventory = player.getInventory();
  const seed = core.ItemIdentifiers.SPIRIT_SEED;
  player.getSkillManager().setCurrentLevel(core.Skill.FARMING, 50, false);
  inventory.adds(seed, 0x7fffffff - 2);
  open();
  t.mock.method(Math, "random", () => 0);
  await send(confirm(23));
  assert.equal(Rewards.getPoints(player), 28);
  assert.equal(inventory.getAmount(seed), 0x7fffffff - 2);
  assert.equal(player.getDialogueManager().getCurrent().getText(), "You didn't have enough free space to carry it.");
  inventory.deleteAtSlot(0, 1);
  await send(next(), confirm(23));
  assert.equal(Rewards.getPoints(player), 13);
  assert.equal(inventory.getAmount(seed), 0x7fffffff);
});
