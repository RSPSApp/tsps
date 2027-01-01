// Run after `yarn build`: node --test tests/larrans-chest-announcement.test.cjs
// Larran's big chest and the Brimstone chest tell the players around them who opened them and what came out (Wiki: Larran's big
// chest, Brimstone chest; the lines and their order are rsprox 819's, 820's, 821's and 2962's, docs/key-chests.md). Real clicks in
// a headless world with every plugin loaded.
require("./helpers/with-hub-plugins.cjs")("interface/LootTracker");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");

const BESIDE_BIG = [3018, 3956, 1];
/** On the ground by the hideout: 24 tiles east of the chest. */
const HIDEOUT = [3042, 3950, 0];
const DROP = /^<col=005f00>(.+) received a drop: (?:([\d,]+) x )?(.+)<\/col>$/;

/** Beside the Brimstone chest at 1309,3783. */
const BESIDE_BRIMSTONE = [1309, 3784, 0];
const VALUABLE = /^<col=ef1020>Valuable drop: (.+) \([\d,]+ coins\)<\/col>$/;

/** Loot drop notifications for anything worth `coins` or more. */
function notifyFrom(s, coins) {
  s.player.getPacketSender().sendVarbit(5399, 1);
  s.player.getPacketSender().sendVarbit(5400, coins);
}

const messages = (s) => s.sdk.client.read.takeMessages().map((line) => (typeof line === "string" ? line : line.text));
const drops = (lines) => lines.filter((line) => line.includes("received a drop"));
const held = (s, name) => s.player.getInventory().getItems().filter((item) => item && item.getId() > 0 && item.getDefinition().getName() === name)
  .reduce((sum, item) => sum + item.getAmount(), 0);

async function unlock(s, chest, option = "Unlock") {
  const run = await s.run(async (sdk) => sdk.client.actions.interactLoc(chest, option), { maxTicks: 20 });
  assert.equal(run.reached, true, run.why);
  await s.ticks(4);
}

test("everyone within 64 tiles hears who opened the big chest and what they got, on any floor", async (t) => {
  const keys = 20;
  const opener = await scenario(t, { at: BESIDE_BIG, seed: 11, name: "opener", inventory: [["Larran's key", keys]] });
  const hideout = await scenario(t, { at: HIDEOUT, name: "hideout" });
  const edge = await scenario(t, { at: [3018 + 60, 3956, 0], name: "edge" });
  const beyond = await scenario(t, { at: [3018 + 70, 3956, 0], name: "beyond" });
  for (const s of [opener, hideout, edge, beyond]) messages(s);
  const before = opener.player.getInventory().getAmount(opener.core.ItemIdentifiers.LARRANS_KEY_2) + opener.player.getInventory().getAmount(opener.core.ItemIdentifiers.LARRANS_KEY_3);
  assert.equal(before, keys);
  for (let n = 1; n <= keys; n++) {
    opener.player.getInventory().getItems().forEach((item, slot) => {
      if (item && item.getId() > 0 && !/Larran's key/.test(item.getDefinition().getName())) opener.player.getInventory().deleteNumber(item.getId(), item.getAmount());
    });
    await unlock(opener, "Larran's big chest");
    const own = messages(opener);
    const [line, ...more] = drops(own);
    assert.equal(more.length, 0, own.join("\n"));
    const [, name, amount = "1", item] = DROP.exec(line);
    assert.equal(name, opener.player.getDisplayName());
    assert.equal(Number(amount.replaceAll(",", "")), held(opener, item), line);
    assert.equal(own[own.indexOf(line) + 1], `You have opened Larran's big chest ${n === 1 ? "once" : `${n} times`}.`);
    assert.deepEqual(drops(messages(hideout)), [line]);
    assert.deepEqual(drops(messages(edge)), [line]);
    assert.deepEqual(drops(messages(beyond)), []);
  }
});

test("one key is one opening and one line, however often the chest is clicked", async (t) => {
  const opener = await scenario(t, { at: BESIDE_BIG, name: "twice", inventory: [["Larran's key", 1]] });
  const other = await scenario(t, { at: HIDEOUT, name: "listener" });
  messages(opener);
  messages(other);
  await unlock(opener, "Larran's big chest");
  await unlock(opener, "Larran's big chest");
  assert.equal(drops(messages(opener)).length, 1);
  assert.equal(drops(messages(other)).length, 1);
});

test("the small chest tells nobody", async (t) => {
  const at = [3280, 3659, 0];
  const opener = await scenario(t, { at, name: "smallchest", inventory: [["Larran's key", 1]] });
  const other = await scenario(t, { at: [at[0] + 3, at[1], 0], name: "beside" });
  messages(opener);
  messages(other);
  await unlock(opener, "Larran's small chest");
  const own = messages(opener);
  assert.ok(own.includes("You have opened Larran's small chest once."), own.join("\n"));
  assert.deepEqual(drops(own), []);
  assert.deepEqual(drops(messages(other)), []);
});

test("a new Dagon'hai piece: the drop line, the count, the valuable drop and the collection log, in that order", async (t) => {
  const opener = await scenario(t, { at: BESIDE_BIG, name: "dagonhai", inventory: [["Larran's key", 1]] });
  const other = await scenario(t, { at: HIDEOUT, name: "hearsonly" });
  PluginManager.createApi("DagonhaiTest").onCustomEvent("drops:chance", ({ player, rules }) => {
    if (player === opener.player) rules.push({ pattern: /dagon'hai/i, multiplier: 1000 });
  });
  notifyFrom(opener, 100_000);
  notifyFrom(other, 100_000);
  opener.player.setAttribute("collection-log:notifications", 1); // the collection log's line in the chat, no pop-up
  messages(opener);
  messages(other);
  await unlock(opener, "Larran's big chest");
  const own = messages(opener);
  const from = own.findIndex((line) => DROP.test(line));
  const item = DROP.exec(own[from])?.[3];
  assert.match(String(item), /^Dagon'hai /, own.join("\n"));
  assert.equal(own[from + 1], "You have opened Larran's big chest once.");
  assert.equal(VALUABLE.exec(own[from + 2])?.[1], item, own.join("\n"));
  assert.equal(own[from + 3], `New item added to your collection log: <col=ff0000>${item}</col>`);
  const heard = messages(other);
  assert.equal(drops(heard).length, 1);
  assert.ok(!heard.some((line) => VALUABLE.test(line)), "the value is told to the opener only");
});

test("the Brimstone chest: those within 15 tiles read the drop line, the opener that or the valuable drop", async (t) => {
  const keys = 6;
  const opener = await scenario(t, { at: BESIDE_BRIMSTONE, seed: 5, name: "brimstone", inventory: [["Brimstone key", keys]] });
  const near = await scenario(t, { at: [1309, 3783 + 15, 0], name: "nearby" });
  const far = await scenario(t, { at: [1309, 3783 + 16, 0], name: "faraway" });
  const tracked = [];
  const sender = opener.player.getPacketSender();
  const send = sender.sendClientScript.bind(sender);
  sender.sendClientScript = (id, ...args) => { if (id === 7192) tracked.push(args); return send(id, ...args); };
  for (let n = 1; n <= keys; n++) {
    const valued = n % 2 === 0;
    notifyFrom(opener, valued ? 1 : 2_000_000_000);
    for (const s of [opener, near, far]) messages(s);
    opener.player.getInventory().getItems().forEach((item) => {
      if (item && item.getId() > 0 && item.getDefinition().getName() !== "Brimstone key") opener.player.getInventory().deleteNumber(item.getId(), item.getAmount());
    });
    await unlock(opener, "Brimstone chest");
    const own = messages(opener);
    const heard = drops(messages(near));
    assert.equal(heard.length, 1, "one line a drop");
    const [, name, amount = "1", item] = DROP.exec(heard[0]);
    assert.equal(name, opener.player.getDisplayName());
    assert.equal(Number(amount.replaceAll(",", "")), held(opener, item), heard[0]);
    const after = own[own.indexOf("You find some treasure in the chest!") + 1];
    if (valued) assert.equal(VALUABLE.exec(after)?.[1], amount === "1" ? item : `${amount} x ${item}`, own.join("\n"));
    else assert.equal(after, heard[0], own.join("\n"));
    assert.equal(own.filter((line) => DROP.test(line) || VALUABLE.test(line)).length, 1, "one of the two, not both");
    assert.ok(own.indexOf(after) < own.indexOf(`You have opened the Brimstone chest ${n === 1 ? "once" : `${n} times`}.`), own.join("\n"));
    assert.deepEqual(drops(messages(far)), []);
    // The client's loot tracker: Konar (8623), an entry of its own for each opening, the item as it is held.
    const [npcId, entry, itemId, count] = tracked.pop();
    assert.deepEqual([npcId, entry, tracked.length], [8623, n, 0]);
    assert.equal(opener.player.getInventory().getAmount(itemId), count);
    assert.equal(count, held(opener, item));
  }
});
