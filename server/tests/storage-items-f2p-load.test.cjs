// Run after `yarn build`: node --test tests/storage-items-f2p-load.test.cjs
// On a free-to-play world the storage plugins load the Forestry kit alone (Wiki: Free-to-play, "The forestry kit and
// felling axe handle are also available in free-to-play."), without the members containers or the containers' death
// handling. A real PluginManager load of the two shipped plugins, on a world.json in free-to-play mode.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { before, test } = require("node:test");

const serverRoot = path.resolve(__dirname, "..");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Item } = require("../dist/game/model/Item");
const { ItemIdentifiers: Items } = require("../dist/util/ItemIdentifiers");

before(async () => {
  await CachePipeline.initialize(serverRoot);
});

test("on a free-to-play world only the Forestry kit loads: bark goes into it, leaves don't, and no death handling", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tsps-storage-f2p-"));
  const cwd = process.cwd();
  const worldModule = require.resolve("../dist/game/definition/WorldDefinition");
  const pluginManagerModule = require.resolve("../dist/plugins/PluginManager");
  try {
    fs.mkdirSync(path.join(directory, "data/definitions"), { recursive: true });
    fs.writeFileSync(
      path.join(directory, "data/definitions/world.json"),
      JSON.stringify({
        spawn: { x: 3222, y: 3219, z: 0 },
        zones: [{ minX: 3200, maxX: 3263, minY: 3200, maxY: 3263, z: 0, tags: ["f2p"] }],
        plugins: { FreeToPlay: true },
      })
    );
    const plugins = path.join(directory, "plugins");
    fs.mkdirSync(plugins);
    for (const name of ["StorageItems.plugin.js", "StorageItemsMembers.plugin.js"]) {
      fs.writeFileSync(path.join(plugins, name), `module.exports = require(${JSON.stringify(path.join(serverRoot, "plugins/items", name))});`);
    }

    process.chdir(directory);
    delete require.cache[worldModule];
    delete require.cache[pluginManagerModule];
    const world = require(worldModule);
    assert.equal(world.isMembersWorld(), false, "the test world is free-to-play");
    const { PluginManager } = require(pluginManagerModule);
    const deathHooks = PluginManager.playerDeathDropsHooks.length;

    // Real PluginManager load: a members-tagged plugin is skipped before register().
    PluginManager.loadFromDirectory(plugins);

    const Storage = require("../plugins/items/storage/Common.StorageItems");
    assert.deepEqual([...Storage.FAMILIES.keys()], ["forestry-kit"], "the kit alone");
    assert.equal(PluginManager.playerDeathDropsHooks.length, deathHooks, "no death handling");

    const kit = new Item(Items.FORESTRY_KIT, 1);
    const inventory = [kit];
    const player = {
      getInventory: () => ({ getValidItems: () => inventory, getItems: () => inventory }),
      getEquipment: () => ({ getValidItems: () => [] }),
      getAttribute: (key) => player.attributes.get(key),
      setAttribute: (key, value) => player.attributes.set(key, value),
      attributes: new Map(),
    };
    const gather = (itemId) => {
      const request = { player, itemId, amount: 2, stored: 0 };
      PluginManager.emitCustomEvent(Storage.GATHER_EVENT, request);
      return request.stored;
    };
    assert.equal(gather(Items.ANIMA_INFUSED_BARK), 2, "the bark goes into the kit");
    assert.equal(gather(Items.OAK_LEAVES), 0, "leaves are members items");
  } finally {
    process.chdir(cwd);
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
