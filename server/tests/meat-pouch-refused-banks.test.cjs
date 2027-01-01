// Run after `yarn build`: node --test tests/meat-pouch-refused-banks.test.cjs
//
// Where a meat pouch empties into the inventory: not at three bankers (Wiki: Large meat pouch, "The pouch cannot be emptied into
// the inventory at these banks"), and on a bank's tiles (Wiki: Bank-use item): 5 by 5 around a bank chest or another banker
// (rsprox 4051), a bank building's floor, and the Ferox Enclave. Real clicks with every plugin loaded, beside the real bankers and the map's own bank chests.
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

/** A small meat pouch filled with three meats, then emptied at `at`, with the banker (if any) `west` tiles west. */
async function emptiedAt(t, at, banker, west = 1) {
  const s = await scenario(t, { at, inventory: [["Small meat pouch", 1], [MEAT, 3]] });
  const npc = banker && PluginManager.spawnNpc({ id: banker, x: at[0] - west, y: at[1], z: at[2] ?? 0, wanderRadius: 0 }, "MeatPouchTest");
  await s.ticks(2);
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
  if (npc) PluginManager.removeNpc(npc); // the next one is looked at alone
  await s.ticks(2);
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

test("a bank chest serves two tiles around it: the Hunters' Guild's, whose chest stands at 1542,3039 (rsprox 4051)", async (t) => {
  assert.deepEqual(await emptiedAt(t, [1542, 3040]), { held: 3, refused: 0 }, "next to it (t1286)");
  assert.deepEqual(await emptiedAt(t, [1544, 3041]), { held: 3, refused: 0 }, "two tiles away");
  assert.deepEqual(await emptiedAt(t, [1545, 3041]), { held: 0, refused: 1 }, "three tiles away");
  assert.deepEqual(await emptiedAt(t, [1550, 3042]), { held: 0, refused: 1 }, "eight tiles away (t1277)");
});

test("a banker serves two tiles around too, a booth the bank's floor, and the Ferox Enclave on every level", async (t) => {
  assert.deepEqual(await emptiedAt(t, [3230, 3230], 1613, 2), { held: 3, refused: 0 }, "a banker two tiles away");
  assert.deepEqual(await emptiedAt(t, [3230, 3230], 1613, 3), { held: 0, refused: 1 }, "a banker three tiles away");
  assert.deepEqual(await emptiedAt(t, [3182, 3440]), { held: 3, refused: 0 }, "Varrock's west bank, away from its booths");
  assert.deepEqual(await emptiedAt(t, [3145, 3630]), { held: 3, refused: 0 }, "the Ferox Enclave, away from its chest");
  assert.deepEqual(await emptiedAt(t, [3143, 3638, 1]), { held: 3, refused: 0 }, "and up its stairs");
});

test("the bank buildings whose booths or bankers don't reach everywhere serve on their whole floor, and not outside", async (t) => {
  assert.deepEqual(await emptiedAt(t, [2845, 2954]), { held: 3, refused: 0 }, "Shilo Village's west wing, six tiles from its banker");
  assert.deepEqual(await emptiedAt(t, [2859, 2954]), { held: 3, refused: 0 }, "and its east wing");
  assert.deepEqual(await emptiedAt(t, [2852, 2959]), { held: 0, refused: 1 }, "in front of its door");
  assert.deepEqual(await emptiedAt(t, [2336, 3805]), { held: 3, refused: 0 }, "Neitiznot's, by the door");
  assert.deepEqual(await emptiedAt(t, [2336, 3803]), { held: 0, refused: 1 }, "outside it");
  assert.deepEqual(await emptiedAt(t, [2330, 3688]), { held: 3, refused: 0 }, "Piscatoris's, three tiles from its banker");
  assert.deepEqual(await emptiedAt(t, [3158, 2836]), { held: 3, refused: 0 }, "the Ruins of Unkah's tent, three tiles from its chest");
  assert.deepEqual(await emptiedAt(t, [2837, 10215]), { held: 3, refused: 0 }, "Keldagrim's back row, nine tiles from its booths");
  assert.deepEqual(await emptiedAt(t, [2837, 10217]), { held: 0, refused: 1 }, "outside it");
});

test("so do the bank rooms with a chest alone: the Legends' Guild's, the Woodcutting Guild's, Mount Karuulm's and the Wintertodt's", async (t) => {
  assert.deepEqual(await emptiedAt(t, [2732, 3376, 2]), { held: 3, refused: 0 }, "the Legends' Guild's, by the ladder");
  assert.deepEqual(await emptiedAt(t, [1591, 3480]), { held: 3, refused: 0 }, "the Woodcutting Guild's, five tiles from its chest");
  assert.deepEqual(await emptiedAt(t, [1591, 3482]), { held: 0, refused: 1 }, "outside it");
  assert.deepEqual(await emptiedAt(t, [1324, 3822]), { held: 3, refused: 0 }, "Mount Karuulm's");
  assert.deepEqual(await emptiedAt(t, [1638, 3944]), { held: 3, refused: 0 }, "the Wintertodt's");
});
