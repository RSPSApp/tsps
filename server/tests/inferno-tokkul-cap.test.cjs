// The Inferno's TokKul for a player whose stack of it is near its limit, with client bytes, world ticks and real saves.
let core, I;
const world = require("./helpers/inferno-world.cjs")("inferno-tokkul-cap", made => ({ core, I } = made));
const assert = require("node:assert/strict");
const { beforeEach, test } = require("node:test");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const Run = require("../plugins/minigames/inferno/Run.Inferno");
const { World, client, connect, leave, ticks, saves } = world;

const MAX = 2147483647, WON = 16440, PAID_AFTER = 7;
const LOGOUT = "cb";
const FULL = "Your inventory is full, so some of your items have been placed on the ground.";
let petWon;

beforeEach(t => {
  petWon = false;
  const random = core.Misc.getRandom.bind(core.Misc);
  t.mock.method(core.Misc, "getRandom", n => n === 99 ? (petWon ? 0 : 1) : random(n));
});

/** TzKal-Zuk's fight, with `held` TokKul in the pack. */
async function fighting(held, { full = false } = {}) {
  const made = await client(), { player } = made, pack = player.getInventory();
  player.setAttribute("inferno:start-wave", 69);
  Run.enter(player);
  for (let i = 0; i < 80 && !Run.sessionOf(player)?.zuk?.started; i++) await ticks(1);
  assert.equal(Run.sessionOf(player).zuk.started, true);
  if (held > 0) pack.adds(I.TOKKUL, held);
  while (full && pack.getFreeSlots() > 0) pack.adds(I.BRONZE_DAGGER, 1);
  const told = [], say = player.sendMessage.bind(player);
  player.sendMessage = message => { told.push(message); return say(message); };
  return { ...made, pack, told };
}
const fall = player => Run.sessionOf(player).zuk.zuk.setHitpoints(0);
const playing = player => Run.sessionOf(player) !== null;
const piles = (player, id) => World.getItems().filter(pile => pile.getOwner() === player.getUsername()
  && !pile.isPendingRemoval() && pile.getItem().getId() === id);
const tileOf = at => `${at.getX()},${at.getY()}`;

/** The stack and the floor after a win paid to `held`; the cape has its own slot unless the pack is full. */
function assertPaid(player, held, { cape = "pack", won = WON } = {}) {
  const fits = Math.min(won, MAX - held), here = tileOf(player.getLocation());
  assert.equal(playing(player), false);
  assert.equal(player.getInventory().getAmount(I.TOKKUL), held + fits, "what the stack can take");
  assert.deepEqual(piles(player, I.TOKKUL).map(pile => [pile.getItem().getAmount(), tileOf(pile.getPosition())]),
    fits < won ? [[won - fits, here]] : [], "the rest at their feet");
  assert.equal(player.getInventory().getAmount(I.INFERNAL_CAPE), cape === "pack" ? 1 : 0);
  assert.equal(piles(player, I.INFERNAL_CAPE).length, cape === "pack" ? 0 : 1);
  assert.equal(Run.completions(player), 1);
}
const clear = player => [I.TOKKUL, I.INFERNAL_CAPE, I.BONES].forEach(id => piles(player, id).forEach(pile => core.ItemOnGroundManager.deregister(pile)));
const count = (told, line) => told.filter(message => message === line).length;

for (const [name, held, said] of [["full", MAX, 1], ["one below its limit", MAX - 1, 1], ["16,439 below it", MAX - WON + 1, 1],
  ["16,440 below it", MAX - WON, 0], ["empty", 0, 0]]) {
  test(`a win with the TokKul stack ${name} loses none of the 16,440`, async () => {
    const { player, told } = await fighting(held);
    fall(player);
    await ticks(PAID_AFTER + 1);
    assertPaid(player, held);
    assert.equal(count(told, FULL), said);
    clear(player);
  });
}

test("a full pack with a full stack has the cape and the TokKul on the floor, and is told once", async () => {
  const { player, told } = await fighting(MAX, { full: true });
  fall(player);
  await ticks(PAID_AFTER + 1);
  assertPaid(player, MAX, { cape: "floor" });
  assert.equal(count(told, FULL), 1);
  clear(player);
});

test("the pet of the same win still follows, and is given once", async () => {
  const { player } = await fighting(MAX);
  petWon = true;
  fall(player);
  await ticks(PAID_AFTER + 1);
  petWon = false;
  assertPaid(player, MAX);
  assert.ok(player.getAttribute("pets:current"));
  assert.equal(player.getInventory().getAmount(I.JAL_NIB_REK) + piles(player, I.JAL_NIB_REK).length, 0);
  clear(player);
});

test("a player who dies before the pay-out finds the rest where they respawn", async () => {
  for (const wait of [0, PAID_AFTER - 1]) {
    const { player, told } = await fighting(MAX - 1);
    fall(player);
    await ticks(wait);
    player.setHitpoints(0);
    for (let i = 0; i < 25 && (playing(player) || player.isFinishingDeath()); i++) await ticks(1);
    await ticks(1);
    assertPaid(player, MAX - 1);
    assert.equal(count(told, FULL), 1);
    clear(player);
  }
});

for (const [name, out, before = 1, held = false] of [
  ["the logout button", made => made.connection.dispatch(decodeClientPackets(Buffer.from(LOGOUT, "hex")))],
  ["a lost connection", made => made.player.getSession().getChannel().close()],
  ["a lost connection while the fight holds them", async made => {
    made.player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(1, core.HitMask.RED).markAttack()]);
    await ticks(1);
    made.player.getSession().getChannel().close();
  }, 2, true],
]) {
  test(`${name} in the tick of the pay-out keeps the rest for the next login`, async () => {
    const made = await fighting(MAX - 1), { name: login, player } = made;
    fall(player);
    await ticks(PAID_AFTER - before);
    await out(made);
    assert.equal(playing(player) || player.isRegistered() === false, true, "not paid while they were still connected");
    await ticks(2);
    assert.equal(player.isRegistered(), held);
    assert.equal(playing(player), false, "paid");
    await leave(player);
    assert.equal(piles(player, I.TOKKUL).length, 0, "nothing on a floor nobody stands on");
    await saves().flush();
    const back = connect(login, saves().load(login)).player;
    back.needsPlacement = false;
    await ticks(3);
    assertPaid(back, MAX - 1);
    clear(back);
    // And not a second time.
    await leave(back);
    await saves().flush();
    const again = connect(login, saves().load(login)).player;
    again.needsPlacement = false;
    await ticks(3);
    assert.equal(again.getInventory().getAmount(I.TOKKUL), MAX);
    assert.equal(piles(again, I.TOKKUL).length, 0);
  });
}

test("a lost run's TokKul, and the doubled one of the Elite Karamja Diary, are kept the same way", async t => {
  const lost = await fighting(MAX);
  Run.leave(lost.player);
  const [pile] = piles(lost.player, I.TOKKUL);
  assert.equal(pile.getItem().getAmount(), Run.failedRunTokkul(68));
  assert.equal(count(lost.told, FULL), 1);
  clear(lost.player);

  const { player } = await fighting(MAX - 20000), emit = world.PM.emitCustomEvent.bind(world.PM);
  t.mock.method(world.PM, "emitCustomEvent", (name, event) => {
    const result = emit(name, event);
    if (name === "diary:tokkul") event.amount = 2 * WON;
    return result;
  });
  fall(player);
  await ticks(PAID_AFTER + 1);
  assertPaid(player, MAX - 20000, { won: 2 * WON });
  clear(player);
});

test("the rest lies on a tile that can be walked to, for its owner alone for 100 ticks, and is gone after 300", async () => {
  const { player } = await fighting(MAX), other = (await client()).player;
  fall(player);
  await ticks(PAID_AFTER + 1);
  const [pile] = piles(player, I.TOKKUL), Ground = core.ItemOnGroundManager;
  assert.equal(core.RegionManager.blocked(pile.getPosition(), null), false);
  assert.equal(pile.getPrivateArea() ?? null, null, "not in the arena that is gone");
  const { createdTick, privateUntilTick, expiresTick } = Ground.getTiming(pile);
  assert.deepEqual([privateUntilTick - createdTick, expiresTick - createdTick], [100, 300]);
  assert.deepEqual([Ground.canSee(player, pile), Ground.canSee(other, pile)], [true, false]);
  await ticks(300);
  assert.equal(piles(player, I.TOKKUL).length, 0);
});

/** The client's Take on a pile, its third option. */
function take(pile) {
  const bytes = Buffer.alloc(8), at = pile.getPosition(), y = at.getY();
  bytes.writeUInt8(103, 0);
  bytes.writeUInt16LE(pile.getItem().getId(), 1);
  bytes.writeUInt8((at.getX() + 128) & 0xff, 3);
  bytes.writeUInt8(at.getX() >> 8, 4);
  bytes.writeUInt8(y >> 8, 5);
  bytes.writeUInt8((y + 128) & 0xff, 6);
  bytes.writeUInt8(0x80, 7);
  const packets = decodeClientPackets(bytes);
  assert.deepEqual([packets[0].x, packets[0].y, packets[0].itemId], [at.getX(), y, pile.getItem().getId()]);
  return packets;
}

test("the rest can be taken once the stack has room, and not before", async () => {
  const { connection, pack, player } = await fighting(MAX);
  fall(player);
  await ticks(PAID_AFTER + 1);
  const [pile] = piles(player, I.TOKKUL);
  await connection.dispatch(take(pile));
  await ticks(2);
  assert.deepEqual([pack.getAmount(I.TOKKUL), piles(player, I.TOKKUL)[0]?.getItem().getAmount()], [MAX, WON]);
  pack.delete(I.TOKKUL, 20000);
  await connection.dispatch(take(pile));
  await ticks(2);
  assert.deepEqual([pack.getAmount(I.TOKKUL), piles(player, I.TOKKUL).length], [MAX - 20000 + WON, 0]);
});
