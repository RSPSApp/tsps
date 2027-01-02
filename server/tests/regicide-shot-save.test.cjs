// A save made while the catapult shot runs (the autosave, which a hard kill falls back on): the loaded bomb is in it, or the shot counts.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
const { setup, ITEM, GIVEN_RABBIT, count, useOnLoc } = require("./helpers/regicide-exits.cjs");

before(setup);
after(() => h.teardown());

/** The player's save as it is now, in its file format. */
function save(f) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const codec = new JsonPlayerPersistence();
  return JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec));
}
/** A new player with that save, three ticks after the login. Those ticks are everyone's: load after the scene, not during it. */
function load(t, text) {
  const codec = new JsonPlayerPersistence();
  const next = h.actor(t, { at: [3222, 3218, 0], done: [] });
  codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec))).applyToPlayer(next.player);
  h.PM.emitPlayerLogin({ player: next.player, username: next.player.getUsername() });
  h.ticks(next, 3);
  return next;
}

async function shoot(t, copies) {
  const f = h.actor(t, { stage: 11, at: [2184, 3188, 0], done: ["underground_pass"], items: [...Array(copies).fill(ITEM.FUSED), ITEM.TINDERBOX],
    attributes: { "quest.regicide.varp329": GIVEN_RABBIT } });
  await useOnLoc(f, ITEM.FUSED, [3978, 2184, 3183]);
  return f;
}

for (const copies of [1, 2]) test(`${copies} fused: a save at each tick of the shot, loaded again, has the bomb or the burnt tent`, async (t) => {
  const f = await shoot(t, copies), saves = [];
  // From the click to five ticks after the shot: a save that has the burnt tent does not have the bomb too.
  for (let after = 0; after < 5 && saves.length < 90; h.tick(f)) {
    saves.push({ text: save(f), held: count(f, ITEM.FUSED) < copies && h.stage(f) === 11 });
    if (h.stage(f) === 12) after++;
  }
  assert.deepEqual([h.stage(f), count(f, ITEM.FUSED)], [12, copies - 1], "the saves changed nothing for the player in the game");
  assert.ok(saves.filter(({ held }) => held).length > 15, "the bomb was out of the pack for that long");
  const wrong = [];
  saves.forEach(({ text }, tick) => {
    const next = load(t, text), left = count(next, ITEM.FUSED), stage = h.stage(next);
    if (left !== (stage === 12 ? copies - 1 : copies)) wrong.push({ tick, left, stage });
  });
  assert.deepEqual(wrong, [], "saves with neither or with both");
});

test("a save with the pack filled up behind the loaded bomb: the login gives it back on the ground", async (t) => {
  const f = await shoot(t, 1);
  for (let i = 0; i < 40 && count(f, ITEM.FUSED) === 1; i++) h.tick(f);
  while (!f.player.getInventory().isFull()) f.player.getInventory().add(new h.core.Item(ITEM.COAL, 1), false);
  const piles = () => h.core.World.getItems().filter((item) => item.getItem().getId() === ITEM.FUSED), before = piles().length;
  const next = load(t, save(f)), dropped = piles().slice(before);
  t.after(() => { for (const pile of dropped) h.core.ItemOnGroundManager.deregister(pile); });
  assert.deepEqual([count(next, ITEM.FUSED), dropped.length, h.stage(next)], [0, 1, 11]);
});

test("a save after the shot was cut short has the bomb once", async (t) => {
  const f = await shoot(t, 2);
  for (let i = 0; i < 40 && count(f, ITEM.FUSED) === 2; i++) h.tick(f);
  f.player.moveTo(new h.core.Location(3213, 3424, 0));
  const saves = [0, 1, 2].map(() => { h.tick(f); return save(f); });
  saves.forEach((text, i) => assert.equal(count(load(t, text), ITEM.FUSED), 2, `tick ${i + 1}`));
});
