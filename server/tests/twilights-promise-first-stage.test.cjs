// Run after `yarn build`: node --test tests/twilights-promise-first-stage.test.cjs
//
// Twilight's Promise, the first talk, as the public recordings in docs/quests/twilights-promise/README.md show it (for
// example rsprox.com 7c529e18 ticks 247-283). Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
require("./helpers/clean-hook-log.cjs");

const ENNIUS_ROOT = 13374, TILE = [1687, 3141, 0];
const DIRECTIONS = "On the other side of the bazaar, south of here.";
const ANSWER = "Okay. Guess I should get going then.";

before(async () => {
  h.key = "twilights_promise";
  await h.setup([TILE], { definitions: true });
});
after(() => h.teardown());

async function readTo(f, text) {
  for (let i = 0; i < 30 && h.shown(f)?.text !== text; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.text, text);
}

async function start(t) {
  const f = h.actor(t, { at: [1687, 3140, 0], done: ["children_of_the_sun"] });
  const ennius = h.spawn(f, ENNIUS_ROOT, TILE);
  await h.talk(f, ennius);
  await readTo(f, "Yes.|No.");
  await h.choose(f, "Yes.");
  assert.equal(h.stage(f), 2);
  await readTo(f, DIRECTIONS);
  return { f, ennius };
}

test("the stage moves with the player's answer, not with Furia's directions", async (t) => {
  const { f } = await start(t);
  assert.equal(h.stage(f), 2);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, ANSWER);
  assert.equal(h.stage(f), 4);
  assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === 9649).map(({ args }) => args[1]), [0, 2, 4]);
});

test("a player who walks off at the directions hears the talk again and moves on from it", async (t) => {
  const { f, ennius } = await start(t);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.tick(f);
  assert.equal(h.stage(f), 2);
  await h.talk(f, ennius);
  assert.match(h.shown(f).text, /^Hey, I recognise you two!/);
  await readTo(f, ANSWER);
  assert.equal(h.stage(f), 4);
});
