const fakeServer = require("./helpers/fake-server.cjs");
const assert = require('node:assert/strict');
const { test } = require('node:test');
const Scripts = require('../plugins/player-sdk/Script.PlayerSdk');
const Slayer = require('../plugins/bots/bot-scripts/SlayerScript.plugin.js');

const script = Scripts.defineBotScript(Slayer.script);

test('the master is the strongest the bot qualifies for', () => {
  assert.equal(Slayer.masterFor(120, 60).name, 'Duradel');
  assert.equal(Slayer.masterFor(120, 20).name, 'Nieve');
  assert.equal(Slayer.masterFor(45, 10).name, 'Vannaka');
  assert.equal(Slayer.masterFor(3, 1).name, 'Turael');
  assert.equal(Slayer.masterFor(99, 99, 'Mazchna').name, 'Mazchna');
});

test('a task is read off the master\'s line, new or still running', () => {
  assert.deepEqual(Slayer.parseTask('Your new task is to kill 183 Aberrant Spectres.'), { name: 'Aberrant Spectres', count: 183 });
  assert.deepEqual(Slayer.parseTask('<col=ff0000>Your new task is to kill 40 goblins.</col>'), { name: 'goblins', count: 40 });
  assert.deepEqual(Slayer.parseTask("You're still hunting bloodveld; you have 44 to go. Come back when you've finished your task."), { name: 'bloodveld', count: 44 });
  assert.equal(Slayer.parseTask('Hello there'), null);
});

test('a task monster is looked up under its singular spawn names', () => {
  assert.ok(Slayer.monsterNames('Aberrant spectres').includes('aberrant spectre'));
  assert.ok(Slayer.monsterNames('Harpie Bug Swarms').includes('harpie bug swarm'));
  assert.ok(Slayer.monsterNames('Wolves').includes('wolf') || Slayer.monsterNames('Wolves').includes('wolve'));
  assert.ok(Slayer.monsterNames('Bats').includes('bat'));
});

test('it asks the master, walks to the monsters and trains until the task is done, twice', async () => {
  const calls = [];
  const tick = { now: 0 };
  const say = ['Your new task is to kill 20 cows.', "You're still hunting goblins; you have 5 to go."];
  let said = null;
  const sdk = {
    tick: () => tick.now,
    async waitForTicks(n) { tick.now += n; },
    getPlayer: () => ({ combatLevel: 45 }), getSkill: () => ({ baseLevel: 30 }),
    getDialog: () => (said ? { text: said, options: [] } : null), getChat: () => [],
    sendContinueDialog() {}, sendClickDialog() {},
    ...fakeServer({ slayerTaskMonsters: () => [], self: () => 'me', location: () => ({ x: 1, y: 1, z: 0 }), npcClusters: (kind, names) => { calls.push(['clusters', kind, names]); return [{ x: 3250, y: 3260, z: 0 }]; } }),
  };
  const actions = {
    async walkTo(x, y) { calls.push(['walk', x, y]); return { success: true }; },
    async interactNpc(npc, option) { calls.push(['talk', String(npc), option]); said = say.shift(); return { success: true }; },
    async dismissBlockingUI() { said = null; },
  };
  const ctx = { sdk, actions, state: {}, log() {}, params: Scripts.resolveParams(script, { tasks: 2 }),
    runScript: async (id, p) => { calls.push(['run', id, p.target, p.until]); } };
  assert.equal(await script.run(ctx), 'stop');
  assert.deepEqual(calls.filter((call) => call[0] === 'talk').map((call) => call[1]), ['/Vannaka/i', '/Vannaka/i']);
  assert.deepEqual(calls.filter((call) => call[0] === 'run').map((call) => call.slice(1)), [['train_combat', '^(cows|cow)$', 'completed your task'], ['train_combat', '^(goblins|goblin)$', 'completed your task']]);
  assert.ok(calls.some((call) => call[0] === 'clusters' && call[1] === 'slayerTask' && call[2].includes('cows')));
});
