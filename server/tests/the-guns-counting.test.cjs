// Run after `yarn build`: node --test tests/the-guns-counting.test.cjs
//
// 'The Guns' counts his lifts aloud: rsprox.com f82409b7009a44c5a18eb9b3e21e8fa2 ticks 202-1300 (docs/quests/tower-of-life/README.md).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const TheGuns = require("../plugins/npcs/TheGuns.plugin.js");
const { countLifts } = TheGuns._test;

const GUNS = 3599, HOME = [2643, 3226, 0], BESIDE = [2644, 3226, 0];

before(async () => {
  h.key = "tower_of_life";
  await h.setup([[2643, 3226]], { definitions: true });
});
after(h.teardown);

test("the spawned builder says one number every three ticks, through a talk too", async (t) => {
  const f = h.actor(t, { at: BESIDE, stage: 0, done: [] });
  const near = () => h.core.World.getNpcsNear(new h.core.Location(...HOME), 1).find((npc) => npc.getId() === GUNS);
  const npc = near() ?? h.spawn(f, GUNS, HOME);
  const said = [];
  npc.forceChat = (text) => said.push([f.tick, text]);
  await h.talk(f, npc);
  h.ticks(f, 31);
  assert.ok(h.shown(f), "his talk is still open");
  assert.ok(said.length >= 10);
  for (let i = 1; i < said.length; i++) {
    assert.equal(said[i][0] - said[i - 1][0], 3);
    assert.equal(Number(said[i][1]), Number(said[i - 1][1]) + 1);
  }
});

test("he loses count between 5,000 and 10,000 and starts again (Wiki)", () => {
  for (const [roll, last] of [[0, 5000], [0.999999, 9999]]) {
    const lifts = countLifts(() => roll);
    const lines = Array.from({ length: last + 5 }, () => lifts.next().value);
    assert.equal(lines[0], "1");
    assert.deepEqual(lines.slice(last - 1), [String(last), "10012...15?", "Huh?", "Bah", "Start again!", "1"]);
  }
});

test("he is members' content, and starts counting with the server, not as the plugin registers", () => {
  assert.equal(TheGuns.members, true);
  const started = [];
  TheGuns.register({ core: h.core, onServerStartup: (hook) => started.push(hook) });
  assert.equal(started.length, 1);
});
