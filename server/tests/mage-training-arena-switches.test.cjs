// Each boot reads a fresh world file. Keep the real plugin paths and load
// the arena beside an unrelated plugin so an empty loader cannot pass.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();

test('the hall and shop are absent when disabled or on a free world', () => {
  const cwd = process.cwd();
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mta-switch-'));
  const plugins = path.join(directory, 'plugins');
  const definition = require.resolve('../dist/game/definition/WorldDefinition');
  const manager = require.resolve('../dist/plugins/PluginManager');
  const arena = require.resolve('../plugins/minigames/MageTrainingArena.plugin');
  try {
    fs.mkdirSync(path.join(directory, 'data/definitions'), { recursive: true });
    fs.mkdirSync(plugins);
    fs.writeFileSync(path.join(plugins, 'MageTrainingArena.plugin.js'), 'module.exports = require(' + JSON.stringify(arena) + ');');
    fs.writeFileSync(path.join(plugins, 'Neighbour.plugin.js'), 'module.exports = { name: "Neighbour", register() {} };');
    process.chdir(directory);
    for (const free of [false, true]) {
      fs.writeFileSync('data/definitions/world.json', JSON.stringify({
        spawn: { x: 3222, y: 3219, z: 0 }, zones: [{ tags: ['f2p'], z: 0, minX: 3200, minY: 3200, maxX: 3263, maxY: 3263 }],
        plugins: { MageTrainingArena: free, FreeToPlay: free },
      }));
      delete require.cache[definition];
      delete require.cache[manager];
      assert.equal(require(definition).isMembersWorld(), !free);
      const { PluginManager } = require(manager);
      PluginManager.loadFromDirectory(plugins);
      const files = [...PluginManager.getLoadedPluginFiles(plugins)].map((file) => path.basename(file));
      assert.deepEqual(files, ['Neighbour.plugin.js']);
    }
  } finally {
    process.chdir(cwd);
    delete require.cache[definition];
    delete require.cache[manager];
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
