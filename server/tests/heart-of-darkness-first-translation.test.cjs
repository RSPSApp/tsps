// Run after `yarn build`: node --test tests/heart-of-darkness-first-translation.test.cjs
// The Tower of Ascension's first trial: varbit 11171 (vmq3_tower_trial_1_first_translation) goes to 1 with the prince's
// answer to the first word of the poem put to him (RSProx 1140: "Makt." continued at tick 6315, the varbit in that tick,
// just before his line). The quest guide waits for it before it sends the player on to the north-west chest.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");

const TRIAL_1 = 32, PASSPHRASE = 34, FIRST_TRANSLATION = 11171;
let createTower, core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  createTower = require("../plugins/quests/hod/Tower.TheHeartOfDarkness");
});

/** A player inside the tower at `stage`: says a line and continues it; the varbit's values the client is sent. */
function inTower(stage) {
  const player = new Player(null), sent = [];
  const sender = new Proxy({}, { get: (_, key) => (key === "sendVarbit" ? (id, value) => { if (id === FIRST_TRANSLATION) sent.push(value); } : () => {}) });
  player.getPacketSender = () => sender;
  const S = new Proxy({ TRIALS_EXPLAINED: 30, TRIAL_1, PASSPHRASE }, { get: (known, key) => known[key] ?? 1000 });
  const tower = createTower({ api: { core }, PAGE: "Transcript:The Heart of Darkness", S, Scenes: { get: () => ({ name: "tower" }) }, stage: () => stage });
  return { sent, say: text => {
    const event = { player, npcId: 13770, step: { player: text }, text };
    tower.handleLine(event);
    const shown = sent.length;
    event.after?.();
    return shown;
  } };
}

test("the prince's first translation is recorded when the word put to him is continued", () => {
  for (const word of ["Makt.", "Takam.", "Uitt.", "Silam."]) {
    const { sent, say } = inTower(TRIAL_1);
    assert.equal(say("Do you think you could help me translate some words?"), 0);
    assert.deepEqual(sent, [], "asking him is not yet a translation");
    assert.equal(say(word), 0, "not while the word is still on screen");
    assert.deepEqual(sent, [1], word);
  }
});

test("a word said after the first trial changes nothing", () => {
  const { sent, say } = inTower(PASSPHRASE);
  say("Makt.");
  assert.deepEqual(sent, []);
});
