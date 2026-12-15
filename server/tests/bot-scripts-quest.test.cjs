const fakeServer = require("./helpers/fake-server.cjs");
const assert = require('node:assert/strict');
const { test } = require('node:test');
const Scripts = require('../plugins/player-sdk/Script.PlayerSdk');
const { QUESTS, chooseOption } = require('../plugins/bots/bot-scripts/quests/Quests.BotScripts');
const Ge = require('../plugins/bots/bot-scripts/ge/Ge.BotScripts');
const script = Scripts.defineBotScript(require('../plugins/bots/bot-scripts/QuestScript.plugin.js').script);

test('dialogue answers: preferred phrases first, then agreeing, never leaving', () => {
  assert.equal(chooseOption(['No.', "What's wrong?", 'Goodbye'], ["what's wrong"]), 1);
  assert.equal(chooseOption(['Goodbye', 'Yes, I will get you that'], []), 1);
  assert.equal(chooseOption(['Goodbye', 'Tell me about the weather'], []), 1);
});

test('what to buy is what the bag is missing', () => {
  const sdk = { countInventoryItems: (re) => (re.test('Egg') ? 1 : 0) };
  assert.deepEqual(Ge.missing(sdk, [['Egg', 1], ['Pot of flour', 1]]), [['Pot of flour', 1]]);
});

test('every quest has steps of known kinds and its parameter choice', () => {
  for (const [key, def] of Object.entries(QUESTS)) {
    assert.ok(def.steps.length && def.name, key);
    for (const step of def.steps) assert.ok(['buy', 'talk', 'kill', 'object'].includes(step.type), `${key} ${step.type}`);
  }
  assert.deepEqual(script.params.quest.choices, Object.keys(QUESTS));
});

test('it buys, talks and stops when the game says the quest is complete', async () => {
  const calls = [];
  let done = false;
  let dialog = null;
  const sdk = {
    ...fakeServer({ self: () => 'me', ask: () => ({}) }),
    countInventoryItems: () => 1, getChat: () => (done ? [{ text: "Congratulations, you've completed a quest: <col=0>Cook's Assistant" }] : []),
    getDialog: () => dialog, sendContinueDialog() { dialog = null; done = true; }, sendClickDialog() { dialog = null; done = true; },
    async waitForTicks() {},
  };
  const actions = {
    async walkTo(x, y) { calls.push(['walk', x, y]); return { success: true }; },
    async talkTo(npc) { calls.push(['talk', String(npc)]); dialog = { options: [{ text: "What's wrong?" }] }; return { success: true }; },
    async dismissBlockingUI() {},
  };
  const ctx = { sdk, actions, state: {}, log() {}, params: Scripts.resolveParams(script, { quest: 'cooks_assistant' }) };
  assert.equal(await script.run(ctx), 'stop');
  assert.deepEqual(calls.find((call) => call[0] === 'talk'), ['talk', '/Cook/i']);
});

test("a quest is complete when the quest log says so: the script stops before any step", async () => {
  const Scripts = require("../plugins/player-sdk/Script.PlayerSdk");
  const { script } = require("../plugins/bots/bot-scripts/QuestScript.plugin.js");
  const def = Scripts.defineBotScript(script);
  const asked = [];
  const sdk = {
    ...fakeServer({ self: () => "me", ask: (event, payload) => { asked.push([event, payload.name]); return { ...payload, complete: true }; } }),
    getChat: () => [],
  };
  const actions = new Proxy({}, { get: () => () => { throw new Error("no step should run"); } });
  const ctx = { sdk, actions, state: {}, log() {}, params: Scripts.resolveParams(def, { quest: "cooks_assistant" }) };
  assert.equal(await def.run(ctx), "stop");
  assert.deepEqual(asked[0], ["quest:is-complete", "Cook's Assistant"]);
});
