const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');

test('Forestry log storage requires both plugins in the current world', async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'forestry-world-'));
  const manager = require.resolve('../dist/plugins/PluginManager');
  const original = require.cache[manager];
  const cwd = process.cwd();
  try {
    const plugins = path.join(root, 'plugins');
    fs.mkdirSync(plugins);
    fs.mkdirSync(path.join(root, 'data/definitions'), { recursive: true });
    for (const [folder, name] of [['minigames', 'Forestry'], ['modes', 'Ironman']]) {
      const file = require.resolve('../plugins/' + folder + '/' + name + '.plugin.js');
      fs.writeFileSync(path.join(plugins, path.basename(file)), 'module.exports = require(' + JSON.stringify(file) + ');');
    }
    for (const [Forestry, Ironman] of [[true, true], [false, true], [true, false], [true, true]]) {
      fs.writeFileSync(path.join(root, 'data/definitions/world.json'), JSON.stringify({ plugins: { Forestry, Ironman } }));
      delete require.cache[manager];
      const { PluginManager: PM } = require(manager);
      process.chdir(root);
      try { PM.loadFromDirectory(plugins); } finally { process.chdir(cwd); }
      assert.equal(PM.getLoadedPluginFiles(plugins).size, Number(Forestry) + Number(Ironman));
      const core = PM.getCoreApi();
      const player = new Player(new PlayerSession({ kind: 'test', isOpen: () => true, send: () => true }),
        new core.Location(3095, 3238, 0));
      player.setUsername('logswitch');
      player.setRegistered(true);
      player.setAttribute('ironman:mode', 'ultimate');
      const npc = PM.spawnNpc({ id: 12119, x: 3096, y: 3238, z: 0, wanderRadius: 0 });
      try {
        const mode = { player, mode: 'none' };
        PM.emitCustomEvent('ironman:mode', mode);
        assert.equal(mode.mode, Ironman ? 'ultimate' : 'none');
        const inventory = player.getInventory();
        inventory.adds(1521, 1);
        const handled = PM.emitItemOnNpc({ player, target: npc, npcId: 6724, itemId: 1521,
          item: inventory.getItems()[0], slot: 0, handled: false });
        assert.equal(handled, Forestry && Ironman);
        assert.equal(!!player.getEnteredAmountAction(), Forestry && Ironman);
        PM.emitServerShutdown({});
        assert.ok(!player.getEnteredAmountAction());
        assert.equal(inventory.getAmount(1521), 1);
      } finally {
        PM.emitPlayerLogout({ player, username: player.getUsername() });
        player.setRegistered(false);
        PM.removeNpc(npc);
        assert.equal(npc.isRegistered(), false);
      }
    }
  } finally {
    process.chdir(cwd);
    require.cache[manager] = original;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
