// Run after `yarn build`: node --test tests/equipment-repair-f2p.test.cjs
// Bob is free-to-play (Wiki: Bob, members No) and his Repair option is in the cache, so EquipmentRepair loads on a
// free-to-play world too: Repair with nothing to repair, and an item he cannot repair, get his recorded lines (rsprox
// 2600 ticks 3572 and 3411). The repairable families are members plugins and do not load there.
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

const BOB = 10619;
const BANNER = 8672;

test("Bob answers Repair and an item he cannot repair on a free-to-play world", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tsps-equipment-repair-f2p-"));
  const cwd = process.cwd();
  const worldModule = require.resolve("../dist/game/definition/WorldDefinition");
  const pluginManagerModule = require.resolve("../dist/plugins/PluginManager");
  try {
    fs.mkdirSync(path.join(directory, "data/definitions"), { recursive: true });
    fs.writeFileSync(path.join(directory, "data/definitions/world.json"), JSON.stringify({
      spawn: { x: 3222, y: 3219, z: 0 },
      zones: [{ minX: 3200, maxX: 3263, minY: 3200, maxY: 3263, z: 0, tags: ["f2p"] }],
      plugins: { FreeToPlay: true },
    }));
    const plugins = path.join(directory, "plugins");
    fs.mkdirSync(plugins);
    // A file that hands the real module on: Windows needs a privilege for a link.
    fs.writeFileSync(path.join(plugins, "EquipmentRepair.plugin.js"), `module.exports = require(${JSON.stringify(path.join(serverRoot, "plugins/items/EquipmentRepair.plugin.js"))});`);

    process.chdir(directory);
    delete require.cache[worldModule];
    delete require.cache[pluginManagerModule];
    assert.equal(require(worldModule).isMembersWorld(), false, "the test world is free-to-play");
    const { PluginManager } = require(pluginManagerModule);
    PluginManager.loadFromDirectory(plugins);
    const core = PluginManager.getCoreApi();

    const lines = [];
    const player = new Player(null);
    player.setRegistered(true);
    player.getSession = () => ({ sendClientPacket: () => true });
    player.getDialogueManager().startDialogues = (chain) => {
      for (const line of chain.getDialogues().values()) lines.push(line.getText());
    };
    const bob = core.NPC.create(BOB, new core.Location(3232, 3201, 0));

    assert.equal(PluginManager.emitNpcInteraction({ player, npc: bob, npcId: BOB, clickType: 4, handled: false }), true);
    assert.deepEqual(lines, ["You don't have anything I can repair."]);

    const banner = new Item(BANNER, 1);
    player.getInventory().setItem(0, banner);
    const event = { player, target: bob, definition: bob.getCurrentDefinition(player), npcId: BOB, targetIndex: bob.getIndex(),
      interfaceId: 149 << 16, item: banner, itemId: BANNER, slot: 0, handled: false };
    assert.equal(PluginManager.emitItemOnNpc(event), true);
    assert.deepEqual(lines.at(-1), "Sorry friend, but I can't do anything with that.");
  } finally {
    process.chdir(cwd);
    delete require.cache[worldModule];
    delete require.cache[pluginManagerModule];
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
