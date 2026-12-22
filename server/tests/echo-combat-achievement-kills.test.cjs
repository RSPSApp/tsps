// From server/: node --test tests/echo-combat-achievement-kills.test.cjs (after yarn build).
// Echo boss kills count towards the Combat Achievements kill-count tasks (Wiki, Raging Echoes, 10 December 2024).
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');

const custom = {};
let Data, Kills;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  const core = PluginManager.getCoreApi();
  const api = new Proxy({ core, onCustomEvent: (name, handler) => { custom[name] = handler; } }, { get: (t, p) => (p in t ? t[p] : () => {}) });
  Data = require('../plugins/achievements/combatachievements/Data.CombatAchievements');
  Data(api);
  require('../plugins/achievements/combatachievements/Progress.CombatAchievements')(api);
  Kills = require('../plugins/achievements/combatachievements/Kills.CombatAchievements');
  Kills(api);
});

test('every Echo boss names monsters Combat Achievements counts', () => {
  for (const name of Object.values(Kills.ECHO_MONSTERS).flat()) assert.ok(Data.monsterNamed(name)?.tasks.length, name);
});

test('a credited Echo kill counts once towards its monster, each king for the Dagannoths', () => {
  const saved = new Map();
  const player = { getAttribute: (k) => saved.get(k), setAttribute: (k, v) => saved.set(k, v), isPlayer: () => true,
    getPacketSender: () => new Proxy({}, { get: () => () => {} }), sendMessage() {} };
  const count = (name) => Kills.killCount(player, Data.monsterNamed(name));
  custom['echo-boss:credited']({ player, boss: 'cerberus' });
  custom['echo-boss:credited']({ player, boss: 'dagannoth-kings' });
  custom['echo-boss:credited']({ player, boss: 'corrupted-hunllef' });
  assert.equal(count('Cerberus'), 1);
  for (const king of ['Rex', 'Prime', 'Supreme']) assert.equal(count(`DK: ${king}`), 1);
  assert.equal(count('Corrupted Hunllef'), 0, "the Gauntlet reports that one");
});
