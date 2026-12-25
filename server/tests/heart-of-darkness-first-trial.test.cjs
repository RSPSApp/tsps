// Run after `yarn build`: node --test tests/heart-of-darkness-first-trial.test.cjs
// The Tower of Ascension's first trial as recorded in RSProx 1140 (ticks 6303 to 6404).
// Varbit 11171 (vmq3_tower_trial_1_first_translation) goes to 1 with the prince's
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

/** A player inside the tower at `stage`: says a line and continues it, reads its papers; what the client is sent. */
function inTower(stage) {
  const player = new Player(null), sent = [], lines = {}, boxes = [];
  const sender = new Proxy({}, { get: (_, key) => (key === "sendVarbit" ? (id, value) => { if (id === FIRST_TRANSLATION) sent.push(value); } : key === "sendString" ? (text, id) => { if (text) lines[id - (808 << 16)] = text; } : () => {}) });
  player.getPacketSender = () => sender;
  const S = new Proxy({ TRIALS_EXPLAINED: 30, TRIAL_1, PASSPHRASE }, { get: (known, key) => known[key] ?? 1000 });
  const reads = {}, api = new Proxy({ core, onItemAction: (name, actions) => { reads[name] = actions; } }, { get: (known, key) => known[key] ?? (() => {}) });
  const tower = createTower({ api, PAGE: "Transcript:The Heart of Darkness", S, Scenes: { get: () => ({ name: "tower" }) }, stage: () => stage,
    held: (_, id) => id === 29883 || id === 29880 || id === 29879, play: (_player, _npc, _variant, steps) => boxes.push(...steps()) });
  tower.register();
  const read = (name, itemId) => Object.values(reads[name])[0]({ player, itemId });
  return { sent, lines, boxes, read, say: text => {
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

test("the completed note gives the pass phrase on the scroll's seventh line, its words between dashes", () => {
  const { lines, read } = inTower(TRIAL_1);
  assert.equal(read("Completed note", 29883), true);
  assert.deepEqual(Object.keys(lines), ["11"]);
  assert.match(lines[11], /^[A-Z][a-z]+ - [A-Z][a-z]+ - [A-Z][a-z]+$/);
});

test("a single scrap says that it is part of a larger note and gives no word away", () => {
  const { lines, boxes, read } = inTower(TRIAL_1);
  read("Scrap of paper", 29880);
  assert.deepEqual(lines, {});
  assert.equal(boxes.length, 1);
  assert.match(boxes[0].text, /^The paper seems to be part of a larger note that has been ripped up\./);
  assert.deepEqual(boxes[0].items, [29880]);
});

test("the poem's title stands out as its directions do, and a direction may come twice", t => {
  t.mock.method(Math, "random", () => 0);
  const { lines, read } = inTower(TRIAL_1);
  read("Poem", 29879);
  assert.equal(lines[7], "<col=faf9f6>Twilight</col>");
  assert.deepEqual([10, 12, 14, 16].map(line => /<col=faf9f6>(\w+)<\/col>/.exec(lines[line])[1]), ["Makt", "Makt", "Makt", "Makt"]);
});
