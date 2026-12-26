// Run after `yarn build`: node --test tests/tourist-trap-captain-key.test.cjs
//
// The Tourist Trap: the Mercenary Captain's talk, the fight and his key (rsprox.com c4d5249a, rev 243, ticks 14595-14676
// and 14731-14734), over real packets with every plugin loaded. Damage goes through the real combat credit and death.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, GATE, setup, enter, has, saidAt, until, play } = require("./tourist-trap-harness.cjs");
before(setup);
after(h.teardown);

const CAPTAIN = 4635, CAPTAIN_TILE = [3273, 3029, 0], DEATH = 836;
const TO_THE_FIGHT = ["Wow! A real captain!", "I'd love to work for a tough guy like you!", "Can't I do something for a strong Captain like you?",
  "Sorry Sir, I don't think I can do that.", "It's a funny captain who can't fight his own battles!"];
const KILLED = "You kill the captain!";
const KEY = "The mercenary captain drops a metal key on the floor. You quickly grab the key and add it to your inventory.";
const BANKED = "After killing the captain, you remember that you stored a mining gate key in your bank.";
const NO_SPACE = "The mercenary captain drops a metal key on the floor, you try to add it to your inventory, but it won't fit in. You drop the key on the floor.";

function meet(t, options = {}) {
  const f = enter(t, { stage: 1, at: GATE, ...options });
  f.captain = h.spawn(f, CAPTAIN, CAPTAIN_TILE);
  f.captain.getMovementCoordinator().setRadius(0);
  return f;
}
/** `player` kills the captain with one hit, which lands now. */
function kill(f, player = f.player) {
  const { HitDamage, HitMask } = h.core;
  f.captain.getCombat().addDamage(player, f.captain.getHitpoints());
  land(f, [new HitDamage(f.captain.getHitpoints(), HitMask.RED).setSource(player)]);
}
function land(f, hits) {
  const queue = f.captain.getCombat().getHitQueue();
  queue.addPendingDamage(hits);
  queue.process(h.core.World.processCycle);
}
/** Metal keys on the floor for this player (another test's key belongs to someone else). */
const keysOnFloor = (f) => h.core.World.getItems().filter((ground) => ground.getItem().getId() === h.core.ItemIdentifiers.METAL_KEY && ground.getOwner() === f.player.getUsername());

test("the captain's talk: his stage directions in boxes, stage 3 on the first, and his blow after the last", async (t) => {
  const f = meet(t);
  await h.talk(f, f.captain);
  const lines = await play(f, TO_THE_FIGHT, (line) => line.text === "The guards gather around to watch the fight.");
  const boxes = lines.filter((line) => line.who === "StatementDialogue");
  assert.deepEqual(boxes.map((line) => [line.text, line.stage]), [
    ["You approach the Mercenary Captain.", 1],
    ["The Captain ponders a moment and then looks at you critically.", 3],
    ["The men around you fall silent and the Captain silently fumes. All eyes turn to the Captain...", 3],
    ["The guards gather around to watch the fight.", 3],
  ]);
  assert.ok(lines.some((line) => line.text.includes("no problem in finishing them all off. Do this for me")));
  assert.equal(f.captain.getCombat().getTarget(), null);
  await h.continueLine(f);
  assert.equal(f.captain.getCombat().getTarget(), f.player);
});

test("a player who has not started the quest keeps stage 0 past the first box", async (t) => {
  const f = meet(t, { stage: 0 });
  await h.talk(f, f.captain);
  await play(f, []);
  assert.equal(h.stage(f), 0);
});

test("his death: the lines, stage 4 and the key in its box all come as he falls", (t) => {
  const f = meet(t, { stage: 3 });
  let falls = -1;
  const perform = f.captain.performAnimation.bind(f.captain);
  f.captain.performAnimation = (animation) => { if (animation.getId() === DEATH) falls = f.tick; return perform(animation); };
  kill(f);
  until(f, () => falls >= 0, 5);
  assert.deepEqual([saidAt(f, KILLED), saidAt(f, KEY), h.stage(f), has(f, "METAL_KEY")], [falls, falls, 4, 1]);
  const box = f.player.getDialogueManager().getCurrent();
  assert.deepEqual([box.constructor.name, box.itemId, h.shown(f).text], ["ItemStatementDialogue", h.core.ItemIdentifiers.METAL_KEY, KEY]);
  h.ticks(f, 6);
  assert.equal(keysOnFloor(f).length, 0);
});

test("his death with a full inventory leaves the key on the floor, still at stage 4", (t) => {
  const f = meet(t, { stage: 3, items: Array(28).fill("SPADE") });
  kill(f);
  h.ticks(f, 8);
  assert.ok(saidAt(f, NO_SPACE) >= 0);
  assert.deepEqual([h.stage(f), has(f, "METAL_KEY"), keysOnFloor(f).length], [4, 0, 1]);
});

test("his death with a key in the bank gives no second one", (t) => {
  const f = meet(t, { stage: 4 });
  f.player.getBank(0).adds(h.core.ItemIdentifiers.METAL_KEY, 1);
  kill(f);
  h.ticks(f, 8);
  assert.ok(saidAt(f, BANKED) >= 0);
  assert.deepEqual([has(f, "METAL_KEY"), keysOnFloor(f).length], [0, 0]);
});

test("a kill by a ring of recoil alone gives the key, as the Wiki says", (t) => {
  const f = meet(t, { stage: 3 });
  const { CombatFactory, Equipment, Item, ItemIdentifiers } = h.core;
  f.player.getEquipment().setItem(Equipment.RING_SLOT, new Item(ItemIdentifiers.RING_OF_RECOIL, 1));
  f.captain.setHitpoints(2);
  CombatFactory.handleRecoil(f.player, f.captain, 10);
  land(f, []);
  h.ticks(f, 3);
  assert.deepEqual([h.stage(f), has(f, "METAL_KEY")], [4, 1]);
});

test("the key goes to whoever killed him: a player beside them keeps stage 3", (t) => {
  const f = meet(t, { stage: 3 });
  const other = enter(t, { stage: 3, at: [3271, 3028, 0] });
  kill(f, other.player);
  h.ticks(f, 6);
  assert.deepEqual([h.stage(f), has(f, "METAL_KEY"), h.stage(other), has(other, "METAL_KEY")], [3, 0, 4, 1]);
});

test("a killer who logged out as he fell gets nothing, and nothing is thrown", (t) => {
  const f = meet(t, { stage: 3 });
  kill(f);
  f.player.setRegistered(false);
  h.ticks(f, 6);
  assert.deepEqual([h.stage(f), has(f, "METAL_KEY")], [3, 0]);
});

test("a full pack: the key lies by the captain in the open world, also for a player who has gone into an instance before he falls", async (t) => {
  for (const gone of [false, true]) {
    const f = meet(t, { stage: 3, items: Array(28).fill("SPADE") });
    kill(f);
    const room = gone ? new h.core.PrivateArea([new h.core.Boundary(CAPTAIN_TILE[0] - 20, CAPTAIN_TILE[0] + 20, CAPTAIN_TILE[1] - 20, CAPTAIN_TILE[1] + 20, 0)]) : null;
    room?.enter(f.player);
    h.ticks(f, 8);
    const [key, ...more] = keysOnFloor(f);
    assert.ok(key && more.length === 0, "one key");
    assert.ok(key.getPrivateArea() === null, gone ? "gone" : "there");
    assert.ok(key.getPosition().equals(new h.core.Location(...CAPTAIN_TILE)));
    assert.ok(f.player.getPrivateArea() === room, "still in there");
    room?.leave(f.player, false);
  }
});
