// Run after `yarn build`: node --test tests/troll-stronghold-guard-keys.test.cjs
//
// Killing Twig and Berry for their cell keys, against the public rsprox.com recordings of the quest
// (docs/quests/troll-stronghold/README.md): ddea51bff7a64971af5b0ad9cd810bb4 t1079-1084 and t1176-1185,
// eccb0e8991794333b2b680e655c7bfc1 t1182-1190 and t1289-1296, 13e499ba511e42998cd4ae7c54da083c t8128-8135 and t8184-8189.
// Real packets, every plugin; the killing hit, the death and the drops are the server's own. Not covered: live's death
// sound 866 at the same ticks, which the shared combat sound data lacks for these two.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");

const TWIG = { name: "Twig", asleep: 4133, awake: 4131, key: 3136, at: [2832, 10079] };
const BERRY = { name: "Berry", asleep: 4134, awake: 4132, key: 3137, at: [2832, 10083] };
const BIG_BONES = 532;
const QUEST_VARP = 317;
let core;

before(async () => {
  h.key = "troll_stronghold";
  await h.setup([TWIG.at], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    core.World.processCycle++;
    core.TaskManager.process();
    for (const one of f.all) one.connection.processTurnPackets();
    for (const one of f.all) {
      one.player.getMovementQueue().beginCycle();
      one.player.getMovementQueue().process();
      core.TaskManager.processWalkTo(one.player.getIndex());
      AreaManager.process(one.player);
      one.player.getSession().flushClient(core.World.processCycle);
      one.player.resetUpdating();
    }
  }
}
function watchFloor(f, one) {
  one.floor = [];
  const sender = one.player.getPacketSender();
  for (const name of ["createGroundItem", "deleteGroundItem"]) {
    const send = sender[name].bind(sender);
    sender[name] = (item) => {
      one.floor.push([f.tick, name === "createGroundItem" ? "add" : "del", item.getItem().getId(), item.getPosition().getX(), item.getPosition().getY()]);
      return send(item);
    };
  }
}
function actor(t, options = {}) {
  const f = h.actor(t, { stage: 30, at: [2833, 10081, 0], done: ["death_plateau"], ...options });
  f.all = [f];
  watchFloor(f, f);
  t.after(() => {
    for (const item of [...core.World.getItems().values()]) core.ItemOnGroundManager.deregister(item);
  });
  tick(f, 6); // a fresh login is busy for its first ticks
  f.calls.length = f.messages.length = 0;
  return f;
}
/** The player's killing hit on the guard; returns the tick of it. */
function kill(f, who, id = who.awake) {
  const npc = h.spawn(f, id, [...who.at, 0]);
  npc.__skipDefaultRespawn = true;
  const hit = new PendingHit(f.player, npc, CombatFactory.getMethod(f.player));
  hit.setTotalDamage(npc.getHitpoints());
  CombatFactory.executeHit(hit);
  npc.getCombat().getHitQueue().process(core.World.getProcessCycle());
  assert.equal(npc.getHitpoints(), 0);
  return f.tick;
}
const added = (one, id) => one.floor.filter(([, what, item]) => what === "add" && item === id);
const stack = (id) => [...core.World.getItems().values()].filter((item) => item.getItem().getId() === id && !item.isPendingRemoval());
const carried = (f, id) => f.player.getInventory().getAmount(id);

for (const who of [TWIG, BERRY]) {
  test(`${who.name} drops one key as he falls, his other drops two ticks later`, async (t) => {
    const f = actor(t);
    const when = kill(f, who);
    tick(f);
    assert.deepEqual(added(f, who.key), [[when + 1, "add", who.key, ...who.at]]);
    assert.deepEqual(added(f, BIG_BONES), []);
    tick(f, 2);
    assert.deepEqual(added(f, BIG_BONES), [[when + 3, "add", BIG_BONES, ...who.at]]);
    tick(f, 5);
    assert.equal(added(f, who.key).length, 1, "the drop roll adds no second key");
    assert.equal(carried(f, who.key), 0, "nor does the quest hand one over");
    assert.deepEqual(f.messages.filter(({ text }) => /key/i.test(text)), []);
  });
}

test("the key is the killer's alone and lies for 200 ticks", async (t) => {
  const f = actor(t);
  const other = h.actor(t, { stage: 30, at: [2833, 10080, 0], done: ["death_plateau"] });
  f.all.push(other);
  watchFloor(f, other);
  tick(f, 6);
  kill(f, TWIG);
  tick(f);
  const [key] = stack(TWIG.key);
  assert.equal(key.getgoesGlobal(), false);
  const { createdTick, expiresTick, privateUntilTick } = core.ItemOnGroundManager.getTiming(key);
  assert.deepEqual([expiresTick - createdTick, privateUntilTick], [200, 0]);
  assert.deepEqual(added(other, TWIG.key), []);
});

test("picked up with a packet; both keys leave varp 317 alone, and the journal knows them", async (t) => {
  const f = actor(t, { at: [2833, 10079, 0] });
  for (const who of [TWIG, BERRY]) {
    kill(f, who);
    tick(f, 5);
    await f.connection.dispatch([{ type: "ground_item_action", itemId: who.key, x: who.at[0], y: who.at[1], optionIndex: 3 }]);
    tick(f, 10);
    assert.equal(carried(f, who.key), 1);
    assert.deepEqual(stack(who.key), []);
  }
  assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendConfig" && args[0] === QUEST_VARP), []);
  assert.ok(h.quest().buildJournal(f.player, h.quest()).includes("I have both cell keys."));
});

test("with a full inventory the key waits on the floor, and no line says the inventory is full", async (t) => {
  const f = actor(t, { items: Array(28).fill(core.ItemIdentifiers.BUCKET) });
  kill(f, BERRY);
  tick(f, 5);
  assert.equal(stack(BERRY.key).length, 1);
  assert.deepEqual(f.messages, [], "nothing was put in the inventory, so nothing is refused");
});

test("a killer who logs out before the guard falls gets no key", async (t) => {
  const f = actor(t);
  kill(f, TWIG);
  f.player.isRegistered = () => false;
  tick(f, 5);
  assert.deepEqual(stack(TWIG.key), []);
});

test("teleporting away on the killing hit: the key lies where the guard fell", async (t) => {
  const f = actor(t);
  kill(f, TWIG);
  f.player.moveTo(new core.Location(3222, 3218, 0));
  tick(f, 5);
  assert.deepEqual(stack(TWIG.key).map((item) => [item.getPosition().getX(), item.getPosition().getY()]), [TWIG.at]);
});

test("a guard killed asleep drops his key the same way", async (t) => {
  const f = actor(t);
  const when = kill(f, TWIG, TWIG.asleep);
  tick(f, 5);
  assert.deepEqual(added(f, TWIG.key), [[when + 1, "add", TWIG.key, ...TWIG.at]]);
});
