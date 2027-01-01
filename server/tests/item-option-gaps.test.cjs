// Run after `yarn build`: node --test tests/item-option-gaps.test.cjs
// Item options that did nothing: Separate on Kbd heads, Empty on four kinds of vial, and "Detatch" on one Echo robeskirt.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");

const TILE = [3222, 3230];
let core, I, C;
before(async () => { ({ core } = await World.start([TILE])); I = core.ItemIdentifiers; C = core.CacheDefinitions; });
after(() => World.stop());

const has = (it, id) => it.getInventory().getAmount(id);
function holding(t, ...ids) {
  const it = World.player(t, TILE);
  for (const id of ids) it.getInventory().adds(id, 1);
  return it;
}
async function click(it, id, option) { await World.clickItem(it, id, option); World.tick(1); }

test("Kbd heads come apart into three ensouled dragon heads, by Separate or a knife", async (t) => {
  const head = C.getObjId("arceuus_corpse_dragon");
  const separated = holding(t, I.KNIFE, I.KBD_HEADS);
  await click(separated, I.KBD_HEADS, "Separate");
  assert.deepEqual([has(separated, head), has(separated, I.KBD_HEADS), has(separated, I.KNIFE)], [3, 0, 1]);
  const used = holding(t, I.KNIFE, I.KBD_HEADS);
  await World.send(used, { type: "inventory_use_on", slot: 0, itemId: I.KNIFE, target: { kind: "inventory", slot: 1, itemId: I.KBD_HEADS } });
  World.tick(1);
  assert.deepEqual([has(used, head), has(used, I.KBD_HEADS)], [3, 0]);
});

test("without a knife or the room the heads stay whole", async (t) => {
  const bare = holding(t, I.KBD_HEADS);
  await click(bare, I.KBD_HEADS, "Separate");
  assert.equal(has(bare, I.KBD_HEADS), 1);
  const full = holding(t, I.KNIFE, I.KBD_HEADS, ...Array(25).fill(I.BONES));
  await click(full, I.KBD_HEADS, "Separate");
  assert.equal(has(full, I.KBD_HEADS), 1);
  full.getInventory().deleteNumber(I.BONES, 1);
  await click(full, I.KBD_HEADS, "Separate");
  assert.deepEqual([has(full, I.KBD_HEADS), has(full, C.getObjId("arceuus_corpse_dragon"))], [0, 3], "two free slots are enough");
});

test("olive oil, sacred oil, serum 208 and unfinished guthix balance and magic essence empty to a vial", async (t) => {
  const names = ["oliveoil", "sacred_oil", "mort_serum_perm", "burgh_unfinished_guthix_balance_"].flatMap((name) => [1, 2, 3, 4].map((dose) => `${name}${dose}`));
  for (const name of [...names, "fairytale2_starflowervial"]) {
    const id = C.getObjId(name);
    const it = holding(t, id);
    await click(it, id, "Empty");
    assert.deepEqual([has(it, id), has(it, C.getObjId("vial_empty"))], [0, 1], name);
    assert.ok(it.messages.includes("You empty the vial."), name);
  }
});

test("Detatch takes the kit off Echo ahrim's robeskirt 75, as Detach does off the robetop 75", async (t) => {
  const kit = (it) => it.getInventory().getValidItems().map((item) => item.getDefinition().getName()).sort();
  const skirt = holding(t, 30529), top = holding(t, 30527);
  await click(skirt, 30529, "Detatch");
  await click(top, 30527, "Detach");
  assert.deepEqual(kit(top), ["Ahrim's robetop 75", "Echo ahrim's ornament kit"]);
  assert.deepEqual(kit(skirt), ["Ahrim's robeskirt 75", "Echo ahrim's ornament kit"]);
});
