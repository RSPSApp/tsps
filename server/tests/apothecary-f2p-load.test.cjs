// Run after `yarn build`: node --test tests/apothecary-f2p-load.test.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { before, test } = require("node:test");

const serverRoot = path.resolve(__dirname, "..");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Item } = require("../dist/game/model/Item");


before(async () => {
  await CachePipeline.initialize(serverRoot);
});

const APOTHECARY_POTIONS = 556;
const STRENGTH_POTION_4 = 113;
const LIMPWURT_ROOT = 225;
const RED_SPIDERS_EGGS = 223;
const COINS = 995;
const STRENGTH_POTION_MADE_EVENT = "apothecary:strength-potion-made";

test("the ordinary Apothecary service loads and charges materials on a free world", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tsps-apothecary-f2p-"));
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
    // A file that hands the real module on: Windows needs a privilege for a link.
    fs.writeFileSync(path.join(plugins, "Apothecary.plugin.js"), `module.exports = require(${JSON.stringify(path.join(serverRoot, "plugins/npcs/Apothecary.plugin.js"))});`);

    process.chdir(directory);
    delete require.cache[worldModule];
    delete require.cache[pluginManagerModule];
    const world = require(worldModule);
    assert.equal(world.isMembersWorld(), false, "the test world is free-to-play");
    const { PluginManager } = require(pluginManagerModule);

    // Real PluginManager load: a members-tagged plugin is skipped before register().
    PluginManager.loadFromDirectory(plugins);

    const player = new Player(null);
    player.setRegistered(true);
    player.getSession = () => ({ sendClientPacket: () => true });
    player.sendMessage = () => true;
    const inventory = player.getInventory();
    inventory.add(new Item(LIMPWURT_ROOT, 1), false);
    inventory.add(new Item(RED_SPIDERS_EGGS, 1), false);
    inventory.add(new Item(COINS, 5), false);

    // The Potions interface is open; Buy-1 on the strength potion reaches the loaded plugin.
    player.setInterfaceId(APOTHECARY_POTIONS);
    const made = [];
    const observer = PluginManager.createApi("ApothecaryF2PTestObserver");
    observer.onCustomEvent(STRENGTH_POTION_MADE_EVENT, (event) => made.push(event));
    const strength = PluginManager.getCoreApi().CacheDefinitions.getComponentId("apothecary_potions:strength");
    const handled = PluginManager.emitInterfaceActionClick({ player, buttonId: strength, action: 0, opId: 1, handled: false });
    assert.equal(handled, true, "the F2P world loaded the Apothecary's Potions buttons");
    assert.equal(inventory.getAmount(STRENGTH_POTION_4), 1, "the service makes the strength potion");
    assert.equal(inventory.getAmount(COINS), 0, "the service takes the 5 coins");
    assert.equal(inventory.getAmount(LIMPWURT_ROOT), 0, "the service consumes the limpwurt root");
    assert.equal(inventory.getAmount(RED_SPIDERS_EGGS), 0, "the service consumes the red spiders' eggs");
    assert.equal(made.length, 1, "a successful purchase emits the diary success event");
    assert.equal(made[0].player, player);
    assert.equal(made[0].amount, 1);
  } finally {
    process.chdir(cwd);
    delete require.cache[worldModule];
    delete require.cache[pluginManagerModule];
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
