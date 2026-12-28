// Run after `yarn build`: node --test tests/song-of-the-elves-herb-patch.test.cjs
// Song of the Elves: Elena's cadantine seed planted in Lletya, as recorded (rsprox 236/911323, ticks 4405-4420).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "song_of_the_elves";
h.tick = h.worldTick; // the seed goes in on the tick after the last step
const SEED = 5301, DIBBER = 5343;
const PATCH = 37270, PATCH_AT = [2321, 3151], BESIDE = [2322, 3153, 0], AWAY = [2322, 3159, 0];
const PROGRESS = "song-of-the-elves:preparation-progress", VARBIT = 9016, BUSY = 12393;
const MAKING_THE_POTION = 120, READY = 76, PLANTED = 78, SPAM = 105;
const PLANT_LINE = "You plant the cadantine seed in the farming patch.";

before(() => h.setup([PATCH_AT], { definitions: true }));
after(() => h.teardown());

const seeds = (f) => f.player.getInventory().getAmount(SEED);
const progress = (f) => f.player.getAttribute(PROGRESS);
const varbits = (f, id) => f.varbits.filter((sent) => sent.id === id).map(({ tick, value }) => [tick, value]);
const spam = (f) => f.messages.filter(({ text }) => text === PLANT_LINE);

function arrive(t, { at = BESIDE, items = [SEED, DIBBER], ready = READY, planting = 0 } = {}) {
  const f = h.actor(t, { stage: MAKING_THE_POTION, at, items, attributes: { [PROGRESS]: ready } });
  if (planting) require("../plugins/skills/farming/Patches.Farming").farmFor(f.player).barbarian = { planting, smashing: 0, autoSmash: false };
  h.ticks(f, 2);
  f.messages.length = f.animations.length = 0;
  f.sounds = [];
  f.varbits = []; // f.calls leaves out what is sent while an interface closes
  const sender = f.player.getPacketSender(), sound = sender.sendSound.bind(sender), varbit = sender.sendVarbit.bind(sender);
  sender.sendSound = (id, ...rest) => { f.sounds.push({ tick: f.tick, id }); return sound(id, ...rest); };
  sender.sendVarbit = (id, value) => { f.varbits.push({ tick: f.tick, id, value }); return varbit(id, value); };
  return f;
}
const use = (f) => h.dispatch(f, { type: "item_on_object", itemId: SEED, widgetId: 149 << 16, objectId: PATCH, x: PATCH_AT[0], y: PATCH_AT[1],
  slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === SEED) });
/** Ticks until the seed is gone; the tick it went. */
function sown(f) {
  for (let i = 0; i < 12 && seeds(f); i++) h.tick(f);
  assert.equal(seeds(f), 0, "the seed is planted");
  return f.tick;
}

test("the seed goes in with the dibbing and its sound, and takes root three ticks later", async (t) => {
  const f = arrive(t);
  await use(f);
  const at = sown(f), tile = f.player.getLocation().clone();
  assert.deepEqual(f.animations, [{ tick: at, id: 2291 }]);
  assert.deepEqual(f.sounds, [{ tick: at, id: 2432 }]);
  assert.deepEqual([h.shown(f), spam(f).length, varbits(f, VARBIT).length], [null, 0, 0], "nothing is said or shown yet");
  await f.connection.dispatch([{ type: "move", worldX: 2326, worldY: 3157, modifierFlags: 0, run: false }]);
  h.ticks(f, 2);
  assert.deepEqual([h.shown(f), spam(f).length], [null, 0]);
  assert.ok(f.player.getLocation().equals(tile), "held while planting");
  h.tick(f);
  assert.deepEqual(spam(f), [{ tick: at + 3, text: PLANT_LINE, type: SPAM }]);
  assert.deepEqual(varbits(f, VARBIT), [[at + 3, PLANTED]]);
  assert.equal(h.shown(f)?.text, "That's the seed planted.");
  assert.equal(f.said.at(-1).tick, at + 3);
  assert.equal(progress(f), PLANTED);
  assert.equal(f.player.getInventory().getAmount(DIBBER), 1, "the dibber is kept");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("a player who walks up plants on the tick after the last step", async (t) => {
  const f = arrive(t, { at: AWAY });
  let moved = 0, last = f.player.getLocation().clone();
  const tick = h.tick;
  h.tick = (actor) => {
    tick(actor);
    if (!actor.player.getLocation().equals(last)) { moved = actor.tick; last = actor.player.getLocation().clone(); }
  };
  t.after(() => { h.tick = tick; });
  await use(f);
  assert.equal(sown(f), moved + 1);
});

test("the talk has the recorded heads, and busy lasts from the tick after the seed until it closes", async (t) => {
  const f = arrive(t), heads = [], sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (widget, animation) => {
    heads.push(typeof animation === "number" ? animation : animation.getId());
    return animate(widget, animation);
  };
  await use(f);
  const at = sown(f);
  h.ticks(f, 3);
  assert.deepEqual(varbits(f, BUSY), [[at + 1, 1]]);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^Great\. I'll keep an eye on the patch/);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Okay, see you later.");
  assert.deepEqual(varbits(f, BUSY), [[at + 1, 1]], "still busy between the lines");
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  assert.deepEqual(varbits(f, BUSY).map(([, value]) => value), [1, 0]);
  assert.deepEqual(heads, [567, 569, 588]);
});

test("walking off from the talk ends busy too", async (t) => {
  const f = arrive(t);
  await use(f);
  sown(f);
  h.ticks(f, 3);
  await f.connection.dispatch([{ type: "move", worldX: 2326, worldY: 3157, modifierFlags: 0, run: false }]);
  h.ticks(f, 2);
  assert.equal(h.shown(f), null);
  assert.deepEqual(varbits(f, BUSY).map(([, value]) => value), [1, 0]);
});

test("a second seed used while planting stays in the pack and says nothing", async (t) => {
  const f = arrive(t, { items: [SEED, DIBBER, SEED] });
  await use(f);
  for (let i = 0; i < 6 && seeds(f) > 1; i++) h.tick(f);
  await use(f);
  h.ticks(f, 3);
  assert.equal(seeds(f), 1);
  assert.equal(f.messages.some(({ text }) => /Ask Elena|Nothing interesting/.test(text)), false);
  assert.equal(f.animations.length, 1);
});

test("without a dibber the seed stays, unless Otto's planting lesson is finished; the dibbing is the same", async (t) => {
  for (const planting of [0, 1, 2]) {
    const f = arrive(t, { items: [SEED], planting });
    await use(f);
    h.ticks(f, 5);
    assert.deepEqual([seeds(f), progress(f), f.animations.length], [1, READY, 0], `planting ${planting}`);
    assert.ok(f.messages.some(({ text }) => text === "You need a seed dibber to do that."), `planting ${planting}`);
  }
  const f = arrive(t, { items: [SEED], planting: 3 });
  await use(f);
  sown(f);
  assert.deepEqual(f.animations.map(({ id }) => id), [2291]);
  h.ticks(f, 3);
  assert.equal(progress(f), PLANTED);
});

test("the seed stays until Elena has prepared the patch", async (t) => {
  const f = arrive(t, { ready: 74 });
  await use(f);
  h.ticks(f, 5);
  assert.deepEqual([seeds(f), progress(f), f.animations.length], [1, 74, 0]);
});

test("the planting is saved on the tick the seed goes, so a logout before it takes root loses nothing", async (t) => {
  const f = arrive(t);
  await use(f);
  sown(f);
  assert.deepEqual([progress(f), spam(f).length], [PLANTED, 0]);
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const codec = new (require("../plugins/persistence/JsonPlayerPersistence.plugin").JsonPlayerPersistence)();
  const save = JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec));
  const back = arrive(t, { items: [], ready: null });
  codec.hydratePlayerSave(JSON.parse(save, codec.reviver.bind(codec))).applyToPlayer(back.player);
  h.PM.emitPlayerLogin({ player: back.player, username: back.player.getUsername() });
  assert.deepEqual([progress(back), seeds(back)], [PLANTED, 0]);
  assert.equal(varbits(back, VARBIT).at(-1)?.[1], PLANTED);
  assert.equal(back.player.getMovementQueue().isMovementBlocked(), false);
});

test("a player moved away while planting has planted it, with no talk, and can move and is not busy", async (t) => {
  const f = arrive(t);
  await use(f);
  sown(f);
  h.tick(f);
  f.player.moveTo(new h.core.Location(...AWAY));
  h.ticks(f, 4);
  assert.deepEqual([h.shown(f), spam(f).length, progress(f)], [null, 0, PLANTED]);
  assert.deepEqual(varbits(f, VARBIT).at(-1)?.[1], PLANTED);
  assert.deepEqual(varbits(f, BUSY).map(([, value]) => value), [1, 0]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});
