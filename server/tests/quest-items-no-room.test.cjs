// Run after `yarn build`: node --test tests/quest-items-no-room.test.cjs
// Olaf's Quest: the damp planks land under a player with a full inventory, and Olaf replaces a lost carving, the
// planks and the map for a player whose bank tabs were never used (they are null until then, the search tab after
// every login too). Real Player, inventory, ground items and saves; the talks are clicks.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");

const OLAF = 4488;
const AT = [2722, 3727, 0];
const LOGS_GIVEN = 20, PRESENTS_DELIVERED = 30, PLANKS_GIVEN = 40, MAP_GIVEN = 60;
let I;

before(async () => {
  h.key = "olafs_quest";
  await h.setup([[AT[0], AT[1]]]);
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

const amount = (f, id) => f.player.getInventory().getAmount(id);
const ground = (f, id) => ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((item) => item.getItem().getId() === id).length;
const unusedTabs = (f) => f.player.getBanks().filter((bank) => bank == null).length;

async function talkToOlaf(f, picks = []) {
  const npc = h.spawn(f, OLAF, [AT[0], AT[1] - 1, AT[2]]);
  return h.converse(f, () => h.talk(f, npc), picks);
}

/** The same player read back from the save by a new login. */
function relogin(t, f) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence();
  const text = JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec));
  const save = codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec)));
  const next = h.actor(t, { at: AT, done: [] });
  save.applyToPlayer(next.player);
  return next;
}

test("the damp planks land under a player with a full inventory and the quest still moves on", async (t) => {
  const f = h.actor(t, { stage: PRESENTS_DELIVERED, at: AT, done: [] });
  t.after(() => ItemOnGroundManager.ownedBy(f.player.getUsername()).forEach((item) => ItemOnGroundManager.deregister(item)));
  for (let slot = 0; slot < 28; slot++) f.player.getInventory().setItem(slot, new h.core.Item(I.LOGS, 1));
  await talkToOlaf(f);
  assert.equal(h.stage(f), PLANKS_GIVEN);
  assert.equal(amount(f, I.DAMP_PLANKS), 0);
  assert.equal(ground(f, I.DAMP_PLANKS), 1, "the planks are on the floor, not gone");
});

for (const [name, login] of [["a bank never used", (t, f) => f], ["a login from a save", relogin]]) {
  test(`Olaf replaces what the player lost, with ${name}`, async (t) => {
    const at = (stage) => {
      const f = login(t, h.actor(t, { stage, at: AT, done: [] }));
      assert.equal(h.stage(f), stage);
      assert.ok(unusedTabs(f) > 0, "some bank tabs are unused");
      return f;
    };
    const carving = at(LOGS_GIVEN);
    carving.player.getInventory().adds(I.CRUDER_CARVING, 1);
    await talkToOlaf(carving);
    assert.deepEqual([amount(carving, I.CRUDE_CARVING), amount(carving, I.CRUDER_CARVING)], [1, 1], "only the lost carving");

    const planks = at(PLANKS_GIVEN);
    const lines = await talkToOlaf(planks);
    assert.equal(amount(planks, I.DAMP_PLANKS), 1);
    assert.match(lines.join("\n"), /So\.\.\.very\.\.\.cold/);

    const map = at(MAP_GIVEN);
    await talkToOlaf(map);
    assert.equal(amount(map, I.SVENS_LAST_MAP), 1);
  });
}

test("planks in the bank are not replaced", async (t) => {
  const f = h.actor(t, { stage: PLANKS_GIVEN, at: AT, done: [] });
  f.player.getBank(3).setItem(0, new h.core.Item(I.DAMP_PLANKS, 1));
  await talkToOlaf(f);
  assert.equal(amount(f, I.DAMP_PLANKS), 0);
});
