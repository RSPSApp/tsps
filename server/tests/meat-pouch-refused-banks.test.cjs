// Run after `yarn build`: node --test tests/meat-pouch-refused-banks.test.cjs
//
// Where a meat pouch doesn't empty into the inventory although a bank is near (Wiki: Large meat pouch, "The pouch cannot be
// emptied into the inventory at these banks"). Real clicks with every plugin loaded, beside the real bankers and the map's own
// bank chests.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { boot, scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");

const CANT = "You can't empty your meat pouch here.";
const MEAT = "Raw wild kebbit";

before(boot);

const pouch = (sdk) => sdk.client.read.getInventory().find((item) => item.name === "Small meat pouch").slot;
const fill = async (sdk) => { sdk.client.write.useItem(pouch(sdk), "Fill"); };
const empty = async (sdk) => { sdk.client.write.useItem(pouch(sdk), "Empty"); };

/** A small meat pouch filled with three meats, then emptied at `at`, with the banker (if any) one tile west. */
async function emptiedAt(t, at, banker) {
  const s = await scenario(t, { at, inventory: [["Small meat pouch", 1], [MEAT, 3]] });
  if (banker) {
    const npc = PluginManager.spawnNpc({ id: banker, x: at[0] - 1, y: at[1], z: at[2] ?? 0, wanderRadius: 0 }, "MeatPouchTest");
    t.after(() => npc.remove?.() ?? s.core.World.getRemoveNPCQueue().push(npc));
    await s.ticks(2);
  }
  const held = () => s.player.getInventory().getItems().filter((item) => item?.getDefinition?.()?.getName?.() === MEAT).length;
  const lines = [];
  const send = s.player.sendMessage.bind(s.player);
  s.player.sendMessage = (line, ...rest) => { lines.push(String(line)); return send(line, ...rest); };
  const choose = async (option) => {
    const run = await s.run(option === "Fill" ? fill : empty, { maxTicks: 10 });
    assert.equal(run.reached, true, run.why);
    await s.ticks(1);
  };
  await choose("Fill");
  assert.equal(held(), 0, "all in the pouch");
  await choose("Empty");
  return { held: held(), refused: lines.filter((line) => line === CANT).length };
}

for (const [where, at, banker] of [
  ["Eniola in the Ourania Cave", [3014, 5625], 8132],
  ["Odovacar in Tarn's Lair", [3195, 4569], 8133],
  ["Emerald Benedict in Rogues' Den", [3043, 4972, 1], 3194],
]) {
  test(`${where}: the pouch stays full, with the line for "not here"`, async (t) => {
    assert.deepEqual(await emptiedAt(t, at, banker), { held: 0, refused: 1 });
  });
}

test("an ordinary banker, the bank chest in Rogues' Den and Mor Ul Rek's banks serve", async (t) => {
  assert.deepEqual(await emptiedAt(t, [3230, 3230], 1613), { held: 3, refused: 0 }, "a banker alone");
  assert.deepEqual(await emptiedAt(t, [3040, 4969, 1]), { held: 3, refused: 0 }, "the chest in Rogues' Den");
  assert.deepEqual(await emptiedAt(t, [2445, 5178], 7677), { held: 3, refused: 0 }, "Mor Ul Rek's outer bank");
  assert.deepEqual(await emptiedAt(t, [2542, 5140], 7678), { held: 3, refused: 0 }, "Mor Ul Rek's inner bank");
});
