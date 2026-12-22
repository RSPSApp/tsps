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
  const api = new Proxy({ core, onCustomEvent: (name, handler) => { custom[name] = handler; }, emitCustomEvent: (name, payload) => custom[name]?.(payload) }, { get: (t, p) => (p in t ? t[p] : () => {}) });
  Data = require('../plugins/achievements/combatachievements/Data.CombatAchievements');
  Data(api);
  require('../plugins/achievements/combatachievements/Progress.CombatAchievements')(api);
  Kills = require('../plugins/achievements/combatachievements/Kills.CombatAchievements');
  Kills(api);
});

test('every Echo boss names monsters Combat Achievements counts', () => {
  for (const name of Object.values(Kills.ECHO_MONSTERS).flat()) assert.ok(Data.monsterNamed(name)?.tasks.length, name);
});

test('saved Echo kills count for the tasks only, each king for the Dagannoths', () => {
  const Progress = require('../plugins/achievements/combatachievements/Progress.CombatAchievements');
  const saved = new Map([['combat-achievements:kills', { 'DK: Rex': 12 }]]);
  const player = { getAttribute: (k) => saved.get(k), setAttribute: (k, v) => saved.set(k, v), isPlayer: () => true,
    getPacketSender: () => new Proxy({}, { get: () => () => {} }), sendMessage() {} };
  const finished = [];
  const complete = Progress.complete;
  Progress.complete = (who, task) => finished.push(task);
  custom['echo-boss:progress'] = (request) => { request.kills = { 'dagannoth-kings': 13, 'grotesque-guardians': 61 }; };
  try {
    custom['league:echo-statistics']({ player });
  } finally {
    Progress.complete = complete;
  }
  assert.equal(Kills.killCount(player, Data.monsterNamed('DK: Rex')), 12, 'the normal count is untouched');
  for (const name of ['DK: Rex', 'Grotesque Guardians']) {
    const count = name === 'DK: Rex' ? 25 : 61;
    for (const task of Data.monsterNamed(name).tasks) {
      if (task.killCount !== null) assert.equal(finished.includes(task), count >= task.killCount, `${name} ${task.killCount}`);
    }
  }
});
