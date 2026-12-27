// Run after `yarn build`: node --test tests/wgs-seed-beam.test.cjs
// While Guthix Sleeps: the rose-tinted lens lights the seed on Betty's counter from the doorway (rsprox 226/1698 tick 2811).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "while_guthix_sleeps";
const LENS = 6956, COUNTER = 10812, SEED_ON_COUNTER = "while-guthix-sleeps:seed-on-counter";
const DOORWAY = [3016, 3259];

before(() => h.setup([[3014, 3259]], { definitions: true }));
after(() => h.teardown());

for (const [where, at] of [["the doorway, as recorded", [3016, 3259, 0]], ["beside the counter", [3014, 3259, 0]], ["behind the counter", [3012, 3258, 0]]]) {
  test(`the lens used from ${where} lights the seed from the doorway`, async (t) => {
    const f = h.actor(t, { stage: 250, at, items: [LENS], attributes: { [SEED_ON_COUNTER]: 1 } });
    await h.dispatch(f, { type: "inventory_use_on", slot: 0, itemId: LENS, target: { kind: "loc", id: COUNTER, x: 3013, y: 3258 } });
    h.ticks(f, 20);
    const here = f.player.getLocation();
    assert.deepEqual([here.getX(), here.getY()], DOORWAY);
    assert.equal(f.player.getAttribute(SEED_ON_COUNTER), 2);
    assert.equal(f.player.getPacketSender().getVarbit(1537), 3);
    assert.ok(f.said.some(({ text }) => text === "You focus the beam of light onto the snapdragon seed."), JSON.stringify(f.said));
  });
}
/** A player in the doorway with the seed on the counter, and what the beam sends them as [tick, what, ...]. */
async function shine(t) {
  const f = h.actor(t, { stage: 250, at: [3016, 3259, 0], items: [LENS], attributes: { [SEED_ON_COUNTER]: 1 } });
  const sent = [], sender = f.player.getPacketSender();
  for (const name of ["sendProjectile", "sendSound", "sendObjectAnimation", "sendItemOnInterfaces"]) {
    const original = sender[name].bind(sender);
    t.mock.method(sender, name, (...args) => { sent.push([f.tick, name, ...args]); return original(...args); });
  }
  const use = () => h.dispatch(f, { type: "inventory_use_on", slot: 0, itemId: LENS, target: { kind: "loc", id: COUNTER, x: 3013, y: 3258 } });
  await use();
  for (let i = 0; i < 5 && !sent.length; i++) h.ticks(f, 1);
  const of = (name) => sent.filter((row) => row[1] === name);
  return { f, of, use, began: sent[0]?.[0], seed: () => f.player.getAttribute(SEED_ON_COUNTER) };
}

test("the beam plays as recorded and the seed is enriched 8 ticks later", async (t) => {
  const { f, of, use, began, seed } = await shine(t);
  const { CacheDefinitions } = h.core;
  const FLASHES = [[30, 50], [60, 80], [90, 110], [120, 130], [150, 170], [180, 200], [210, 230], [240, 260]];
  assert.deepEqual(of("sendProjectile").map(([tick, , from, to, , end, id, startHeight, endHeight, , start, angle, progress]) =>
    [tick, from.getX(), from.getY(), to.getX(), to.getY(), id, start, end, startHeight, endHeight, angle, progress]),
  FLASHES.map(([start, end]) => [began, 3016, 3259, 3013, 3258, 2842, start, end, 43, 31, 0, 100]));
  assert.deepEqual(of("sendSound").map(([tick, , ...sound]) => [tick, ...sound]), FLASHES.map(([start]) => [began, 1359, 1, start]));
  assert.deepEqual(of("sendObjectAnimation").map(([tick, , object, animation]) => [tick, object.getLocation().getX(), animation.getId()]),
    [[began, 3013, CacheDefinitions.getSeqId("wgs_snapdragon_desk_seed_enriched")]]);
  assert.deepEqual(f.animations.at(-1), { tick: began, id: 11283 });
  assert.equal(of("sendItemOnInterfaces").length, 1, "the box, without its continue");
  await use();
  await h.dispatch(f, { type: "walk", x: 3014, y: 3259 });
  h.ticks(f, began + 7 - f.tick);
  assert.equal(seed(), 1);
  assert.equal(of("sendSound").length, 8, "a second use meanwhile starts nothing");
  h.ticks(f, 1);
  assert.deepEqual([seed(), f.player.getPacketSender().getVarbit(1537)], [2, 3]);
  assert.equal(of("sendItemOnInterfaces").at(-1)[0], began + 8, "the box comes back with its continue");
  assert.deepEqual([f.player.getLocation().getX(), f.player.getMovementQueue().isMovementBlocked()], [3016, false]);
});

const BOX = 193;
const chatbox = (f) => f.player.getPacketSender().getChatboxGroupId();

test("a player moved away before the beam is done has not enriched the seed, can walk, and the beam's box is closed", async (t) => {
  const { f, seed } = await shine(t);
  assert.equal(chatbox(f), BOX);
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  h.ticks(f, 10);
  assert.equal(seed(), 1);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(chatbox(f), -1, "the box without a continue is taken down");
});

test("a player moved away whose chatbox is another talk's by then keeps that talk", async (t) => {
  const { f, seed } = await shine(t);
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  const { DialogueChainBuilder, StatementDialogue, EndDialogue } = h.core;
  f.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, "Another talk.")).add(new EndDialogue(1)));
  const group = chatbox(f);
  assert.notEqual(group, BOX);
  h.ticks(f, 10);
  assert.equal(seed(), 1);
  assert.equal(chatbox(f), group, "the other talk stays open");
  assert.equal(f.player.getDialogueManager().isActive(), true);
});

test("a player moved away with a main interface open keeps it when the beam's box is taken down", async (t) => {
  const { f } = await shine(t);
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  f.player.getPacketSender().sendInterface(5063);
  const open = f.player.getInterfaceId();
  assert.equal(open, 5063);
  h.ticks(f, 10);
  assert.equal(chatbox(f), -1);
  assert.equal(f.player.getInterfaceId(), open, "the interface opened since stays");
});

test("a lens gone when the beam ends enriches nothing and the box is closed", async (t) => {
  const { f, seed } = await shine(t);
  f.player.getInventory().deleteNumber(LENS, 1);
  h.ticks(f, 10);
  assert.equal(seed(), 1);
  assert.equal(chatbox(f), -1);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});
