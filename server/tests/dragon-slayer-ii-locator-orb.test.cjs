// Run after `yarn build`: node --test tests/dragon-slayer-ii-locator-orb.test.cjs
//
// The Locator orb's Feel as live answers it, clicked by packet on a real player with every plugin loaded: rsprox local
// 1003256 (rev 243) ticks 90-122, 426 (rev 232) ticks 1074-1108, 2510 (rev 229, a PvP world) ticks 841-923.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PLAIN = "The locator orb is unstable and hurts you as you use it.";
const WARM = 1202; // history_key_warm
const HURT = [518, 519, 520, 521]; // human_hit_1-4
const BLOCK = 511; // human_block, with nothing worn
let I, core;

before(async () => {
  h.key = "dragon_slayer_ii";
  await h.setup([[2688, 3456]], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

function actor(t, { hitpoints = 99, stage = h.quest().completionValue, at = [2727, 3493, 0], attributes } = {}) {
  const f = h.actor(t, { stage, at, done: [], items: [I.LOCATOR_ORB], attributes });
  f.player.setRegistered(true);
  f.player.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99);
  f.player.setHitpoints(hitpoints);
  f.sounds = [];
  const sender = f.player.getPacketSender(), send = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, loops, delay, volume) => { f.sounds.push([id, delay]); return send(id, loops, delay, volume); };
  h.ticks(f, 2);
  return f;
}

/** One tick with this many Feels in it; what the player got from it. */
async function feel(f, clicks = 1, beforeHits = () => {}) {
  f.messages.length = f.sounds.length = 0;
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === I.LOCATOR_ORB);
  const click = { type: "inventory_action", widgetId: 149 << 16, slot, itemId: I.LOCATOR_ORB, option: "Feel", optionIndex: 1 };
  core.World.processCycle++;
  await f.connection.dispatch(Array.from({ length: clicks }, () => ({ ...click })));
  f.connection.processTurnPackets();
  beforeHits();
  f.player.getCombat().getHitQueue().process(core.World.processCycle);
  const hits = f.player.getTickHits().map((hit) => [hit.getHitmask(), hit.getDamage()]);
  f.player.resetUpdating();
  return { hits, sounds: [...f.sounds], messages: f.messages.map(({ type, text }) => [type, text]), hitpoints: f.player.getHitpoints() };
}
const hurtOnly = (sounds) => {
  assert.equal(sounds.length, 2, JSON.stringify(sounds));
  assert.deepEqual(sounds[0], [WARM, 0]);
  assert.ok(HURT.includes(sounds[1][0]) && sounds[1][1] === 20, JSON.stringify(sounds));
};

test("a Feel plays the orb's sound, hits 10 with the hurt voice and says so in a filterable message, on its own tick", async (t) => {
  const f = actor(t);
  for (const left of [89, 79]) {
    const got = await feel(f);
    assert.deepEqual(got.hits, [[core.HitMask.RED, 10]]);
    assert.equal(got.hitpoints, left);
    assert.deepEqual(got.messages, [[core.ChatType.SPAM, PLAIN]]);
    hurtOnly(got.sounds);
  }
});

test("a tick answers one Feel, however many clicks came in it (426: up to four a tick, one answer each)", async (t) => {
  const f = actor(t);
  for (const [clicks, left] of [[4, 89], [3, 79], [1, 69]]) {
    const got = await feel(f, clicks);
    assert.deepEqual(got.hits, [[core.HitMask.RED, 10]], `${clicks} clicks`);
    assert.equal(got.hitpoints, left);
    assert.equal(got.messages.length, 1);
    hurtOnly(got.sounds);
  }
});

test("the hit stops at 1 Hitpoint, and there it is a 0 with the block sound (426 ticks 1087-1089, 2510 tick 841)", async (t) => {
  for (const hitpoints of [12, 10, 9, 4, 2]) {
    const f = actor(t, { hitpoints });
    const got = await feel(f);
    assert.deepEqual(got.hits, [[core.HitMask.RED, Math.min(10, hitpoints - 1)]]);
    assert.equal(got.hitpoints, Math.max(1, hitpoints - 10));
  }
  const f = actor(t, { hitpoints: 1 });
  for (let i = 0; i < 2; i++) {
    const got = await feel(f, 2);
    assert.deepEqual(got.hits, [[core.HitMask.BLUE, 0]]);
    assert.equal(got.hitpoints, 1);
    assert.deepEqual(got.sounds, [[WARM, 0], [BLOCK, 20]]);
    assert.deepEqual(got.messages, [[core.ChatType.SPAM, PLAIN]]);
  }
});

test("another hit landing first on that tick leaves the orb less to take, so it still can't kill", async (t) => {
  const f = actor(t, { hitpoints: 15 });
  const got = await feel(f, 1, () => {
    const queue = f.player.getCombat().getHitQueue(), orb = queue.pendingDamage.splice(0);
    queue.addPendingDamage([new core.HitDamage(12, core.HitMask.RED), ...orb]);
  });
  assert.deepEqual(got.hits, [[core.HitMask.RED, 12], [core.HitMask.RED, 2]]);
  assert.equal(got.hitpoints, 1);
});

test("while the key piece is looked for the orb still points the way, filterable like the rest", async (t) => {
  const f = actor(t, { stage: 8, attributes: { "dragon-slayer-ii:morytania-step": 5, "dragon-slayer-ii:locator-target": [2737, 3503] } });
  const got = await feel(f, 3);
  assert.deepEqual(got.messages, [[core.ChatType.SPAM, "The locator orb glows and pulls you north-east. It shocks you as you use it."]]);
  assert.deepEqual(got.hits, [[core.HitMask.RED, 10]]);
  hurtOnly(got.sounds);
});

test("without the orb nothing is felt", async (t) => {
  const f = actor(t);
  f.player.getInventory().resetItems();
  const got = await feel(f);
  assert.deepEqual([got.hits, got.sounds, got.hitpoints], [[], [], 99]);
});
