// Run after `yarn build`: node --test tests/twilights-promise-judgement.test.cjs
//
// Velam's execution as the public recordings in docs/quests/twilights-promise/README.md show it (for example rsprox.com
// 7c529e18 ticks 1706-1767). Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
require("./helpers/clean-hook-log.cjs");

const ENNIUS_ROOT = 13375, TILE = [1684, 3156, 0];
const LAST_WORDS = "For you, this is the only thing that's right.";
let core;

before(async () => {
  h.key = "twilights_promise";
  await h.setup([TILE], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

const sounds = (f) => f.calls.filter(({ name }) => name === "sendSoundEffect").map(({ tick, args }) => [tick, args[0], args[2]]);
const stands = () => [...core.World.getNpcs()].some((npc) => npc?.getId() === 12909);

async function toTheVerdict(t) {
  const f = h.actor(t, { stage: 28, at: [1684, 3157, 0], done: ["children_of_the_sun"], items: [28974] });
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  await h.talk(f, h.spawn(f, ENNIUS_ROOT, TILE));
  for (let i = 0; i < 80 && h.shown(f)?.text !== LAST_WORDS; i++) {
    if (h.shown(f)?.text) await h.continueLine(f);
    else h.tick(f);
  }
  assert.equal(h.shown(f)?.text, LAST_WORDS);
  assert.deepEqual(sounds(f), []);
  assert.equal(stands(), true);
  return f;
}

test("the blow is heard with the swing, and Velam's fall a tick later", async (t) => {
  const f = await toTheVerdict(t);
  await h.continueLine(f);
  const [[at]] = sounds(f);
  h.ticks(f, 3);
  assert.deepEqual(sounds(f), [[at, 2500, 5], [at + 1, 1979, 0], [at + 1, 512, 20]]);
  assert.equal(stands(), true);
  h.tick(f);
  assert.equal(stands(), false, "gone four ticks after the swing");
});

test("a player who logs out as the blow falls hears nothing more, and comes back to the palace", async (t) => {
  const f = await toTheVerdict(t);
  await h.continueLine(f);
  const heard = sounds(f).length;
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 6);
  assert.equal(sounds(f).length, heard);
  assert.equal(h.stage(f), 30);
  const at = f.player.getLocation();
  assert.deepEqual([at.getX(), at.getY()], [1683, 3156]);
});
