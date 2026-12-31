// Run after `yarn build`: node --test tests/larrans-chest-announcement.test.cjs
// Larran's big chest tells everyone around its ship who opened it and what came out (Wiki: Larran's big chest; the words are
// rsprox 820's and 821's, docs/key-chests.md). Real clicks in a headless world with every plugin loaded.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const BESIDE_BIG = [3018, 3956, 1];
/** On the ground by the hideout: 24 tiles east of the chest. */
const HIDEOUT = [3042, 3950, 0];
const DROP = /^<col=005f00>(.+) received a drop: (?:([\d,]+) x )?(.+)<\/col>$/;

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
