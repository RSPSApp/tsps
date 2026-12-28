// Run after `yarn build`: node --test tests/goblin-mail-dyeing-f2p.test.cjs
// Goblin mail dyes on a free-to-play world, where the Land of the Goblins is not loaded: yellow, blue, orange and
// purple dye work, the members' black dye does not. Every free plugin is loaded, and each use is the client's own
// packet.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test, before, after, mock } = require("node:test");

// The shipped world with its FreeToPlay switch on, before anything reads it.
const worldFile = path.resolve(__dirname, "../data/definitions/world.json");
const localFile = path.resolve(__dirname, "../data/definitions/world.local.json");
const world = JSON.parse(fs.readFileSync(worldFile, "utf8"));
const freeWorld = JSON.stringify({ ...world, plugins: { ...world.plugins, FreeToPlay: true } });
const read = fs.readFileSync, exists = fs.existsSync;
mock.method(fs, "readFileSync", (file, ...args) => (file === worldFile ? freeWorld : read(file, ...args)));
mock.method(fs, "existsSync", (file) => file !== localFile && exists(file));
const h = require("./quest-capture-harness.cjs");

before(async () => {
  h.key = "goblin_diplomacy";
  await h.setup([[3222, 3218]]);
});
after(() => h.teardown());

test("yellow, blue, orange and purple dye colour goblin mail on a free world; black dye is refused", async (t) => {
  const { ItemIdentifiers: I, Item, WorldDefinition } = h.core;
  assert.equal(WorldDefinition.isMembersWorld(), false);
  assert.equal(h.quest("land_of_the_goblins"), undefined);
  for (const [dye, result] of [
    [I.YELLOW_DYE, I.YELLOW_GOBLIN_MAIL], [I.BLUE_DYE, I.BLUE_GOBLIN_MAIL], [I.ORANGE_DYE, I.ORANGE_GOBLIN_MAIL],
    [I.PURPLE_DYE, I.PURPLE_GOBLIN_MAIL], [I.BLACK_DYE, null],
  ]) {
    const f = h.actor(t, { at: [3222, 3218, 0], done: [] });
    const inventory = f.player.getInventory();
    inventory.setItem(0, new Item(dye, 1));
    inventory.setItem(1, new Item(I.GOBLIN_MAIL, 1));
    await f.connection.dispatch([{
      type: "inventory_use_on", slot: 0, itemId: dye, target: { kind: "inventory", slot: 1, itemId: I.GOBLIN_MAIL },
    }]);
    h.tick(f);
    const ids = [0, 1].map((slot) => inventory.getItems()[slot]?.getId() ?? -1);
    assert.deepEqual(ids, result ? [-1, result] : [dye, I.GOBLIN_MAIL]);
  }
});
