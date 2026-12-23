// Run after `yarn build`: node --test tests/mixology-belt.test.cjs
// The potion on the conveyor belt is seen by everyone up to three map zones from it. rsprox.net recordings: another
// player's hand-in, sent to the recorded player at the levers and beyond (4186, tick 176; 4187, ticks 102 and 123), at
// 1392,9315 (4184, ticks 158, 211 and 216) and at 1398,9313 (4186, tick 112; 4187, ticks 38 and 42). The player who
// hands it in: 4197 (ticks 16 and 134). Normal world 367, revision 238. Two or three potions at once send one projectile,
// the first potion's: 1107 (tick 8859), 4202 (tick 126) and 4209 (tick 78), Leagues worlds, as the maintainers read them.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const M = require("./mixology-harness.cjs");
const { Shared, PM } = M;

const BELT = { id: 54917, x: 1394, y: 9331 };
const AT_BELT = [1394, 9330];
const AT_LEVERS = [1394, 9322];
const FAR_AWAY = [1394, 9290];
const MMA = 2;

before(M.start);
after(M.stop);

const finished = (index = MMA) => {
  const { Item } = PM.getCoreApi();
  return new Item(Shared.potion(index).finished, 1, { [Shared.META.MODIFIER]: Shared.MODIFIER.ALEMBIC });
};
const projectiles = (f) => f.seen.filter((line) => line.includes(" projectile "));

/** The actors stand in for the world's player list; who is near enough stays the plugin's own choice. */
function inWorld(t, ...fs) {
  t.mock.method(PM.getCoreApi().World, "forEachNetworkPlayer", (visit) => fs.forEach((f) => f.online && visit(f.p)));
}

async function handIn(...fs) {
  await M.click(fs[0], BELT);
  M.tick(...fs);
  M.tick(...fs);
}

test("a hand-in: the player at the belt and one at the levers are each sent the same projectile, once", async (t) => {
  const hand = M.actor(t, AT_BELT, { items: [finished()] });
  const other = M.actor(t, AT_LEVERS);
  inWorld(t, hand, other);
  await handIn(hand, other);
  const graphic = PM.getCoreApi().CacheDefinitions.getSpotanimId("mm_conveor_travel_mma");
  const sent = `1 projectile ${graphic} 1394,9331 1394,9333 heights 120,120 slope 0 progress 0 cycles 10,120`;
  assert.deepEqual(projectiles(hand), [sent]);
  assert.deepEqual(projectiles(other), [sent]);
});

test("the other player is sent no message, sound or resin of the hand-in", async (t) => {
  const hand = M.actor(t, AT_BELT, { items: [finished()] });
  const other = M.actor(t, AT_LEVERS);
  inWorld(t, hand, other);
  await handIn(hand, other);
  assert.deepEqual(other.seen.filter((line) => /^\d+ (chat|sound|varbit|anim)/.test(line)), []);
});

for (const [where, at, sent] of [
  ["1392,9315, 16 tiles away in the lobby (4184 t158)", [1392, 9315], 1],
  ["1398,9313, 18 tiles away by the refiner (4186 t112, 4187 t38)", [1398, 9313], 1],
  ["the last tile of the third zone south", [1394, 9304], 1],
  ["the first tile of the fourth zone south", [1394, 9303], 0],
  ["the last tile of the third zone east", [1423, 9331], 1],
  ["the first tile of the fourth zone east", [1424, 9331], 0],
]) {
  test(`another player at ${where}: ${sent ? "sent" : "not sent"}`, async (t) => {
    const hand = M.actor(t, AT_BELT, { items: [finished()] });
    const other = M.actor(t, at);
    inWorld(t, hand, other);
    await handIn(hand, other);
    assert.equal(projectiles(hand).length, 1);
    assert.equal(projectiles(other).length, sent);
  });
}

test("another player upstairs, or in an instance of their own, is sent nothing", async (t) => {
  const { Location } = PM.getCoreApi();
  const hand = M.actor(t, AT_BELT, { items: [finished()] });
  const above = M.actor(t, AT_LEVERS);
  above.p.setLocation(new Location(AT_LEVERS[0], AT_LEVERS[1], 1));
  const instanced = M.actor(t, AT_LEVERS);
  t.mock.method(instanced.p, "getPrivateArea", () => ({ countsAsMainWorld: () => false }));
  inWorld(t, hand, above, instanced);
  await handIn(hand);
  assert.equal(projectiles(hand).length, 1);
  assert.deepEqual([projectiles(above), projectiles(instanced)], [[], []]);
});

test("a player who has logged out or teleported away before the hand-in is sent nothing", async (t) => {
  const hand = M.actor(t, AT_BELT, { items: [finished()] });
  const gone = M.actor(t, AT_LEVERS);
  const away = M.actor(t, AT_LEVERS);
  inWorld(t, hand, gone, away);
  M.logout(gone);
  away.p.moveTo(new (PM.getCoreApi().Location)(3222, 3218, 0));
  await handIn(hand, gone, away);
  assert.equal(projectiles(hand).length, 1);
  assert.deepEqual([projectiles(gone), projectiles(away)], [[], []]);
});

test("a player too far away is sent nothing", async (t) => {
  const hand = M.actor(t, AT_BELT, { items: [finished()] });
  const far = M.actor(t, FAR_AWAY);
  inWorld(t, hand, far);
  await handIn(hand, far);
  assert.equal(projectiles(hand).length, 1);
  assert.deepEqual(projectiles(far), []);
});

test("nothing to hand in: no projectile for anyone", async (t) => {
  const hand = M.actor(t, AT_BELT);
  const other = M.actor(t, AT_LEVERS);
  inWorld(t, hand, other);
  await handIn(hand, other);
  assert.deepEqual([projectiles(hand), projectiles(other)], [[], []]);
});

const NPC_INFO = 21;
const CHATTER = Shared.NPC.CONVEYOR_CHATTER;

/** The ids of the NPCs an NPC_INFO frame puts in the client's view. */
function npcsAdded(frame) {
  const large = (frame[7] & 1) === 1, crossFloor = (frame[7] & 2) !== 0, data = frame.subarray(14);
  let bit = 0;
  const bits = (width) => {
    assert.ok(bit + width <= data.length * 8, "the frame ends where its end marker is");
    let value = 0;
    for (; width > 0; width--, bit++) value = value * 2 + ((data[bit >> 3] >> (7 - (bit & 7))) & 1);
    return value;
  };
  for (let known = bits(8); known > 0; known--) {
    const kind = bits(1) ? bits(2) : 0;
    if (kind === 1) bits(4);
    if (kind === 2) bits(bits(1) ? 7 : 4);
  }
  const ids = [];
  while (bits(16) !== 0xffff) {
    bits(1);
    if (bits(1)) bits(32);
    bits(1 + (large ? 16 : 10) + 3);
    ids.push(bits(16));
    if (crossFloor) bits(2);
  }
  return ids;
}

/** The actors in the world's own player list, ticked by World.process; `f.npcInfo` keeps the NPC_INFO frames sent. */
function inRealWorld(t, ...fs) {
  const { World } = PM.getCoreApi();
  for (const f of fs) {
    const session = f.p.getSession();
    const send = session.sendClientPacket.bind(session);
    f.npcInfo = [];
    t.mock.method(session, "sendClientPacket", (frame) => {
      if (frame[0] === NPC_INFO) f.npcInfo.push(Buffer.from(frame));
      return send(frame);
    });
    session.setPlayer(f.p);
    session.setTurnPacketProcessor(() => f.c.processTurnPackets());
    t.mock.method(f.p, "onAdd", () => {});
    t.mock.method(f.p, "onRemove", () => {});
    f.p.setRegistered(false);
    assert.ok(World.getPlayers().add(f.p));
    t.after(() => {
      f.p.setRegistered(true); // The actor's own logout has run by now; the list only drops a registered player.
      World.getPlayers().remove(f.p);
      World.refreshActiveRegions();
    });
  }
  World.refreshActiveRegions();
  World.process();
}

const chatters = (f) => [...PM.getCoreApi().World.getNpcs()].filter((npc) => npc?.getId() === CHATTER && npc.getOwner() === f.p);
const timesAdded = (f) => f.npcInfo.flatMap(npcsAdded).filter((id) => id === CHATTER).length;
const textsSent = (f) => f.npcInfo.filter((frame) => frame.includes("+10 Mox</col>") || frame.includes("+10 Aga</col>")).length;

test("the text over the belt: only the player who handed in is sent its NPC and its words", async (t) => {
  const { World } = PM.getCoreApi();
  const hand = M.actor(t, AT_BELT, { items: [finished()] });
  const beside = M.actor(t, [1395, 9330]);
  inRealWorld(t, hand, beside);
  await M.click(hand, BELT);
  World.process();
  assert.equal(chatters(hand).length, 1, "the hand-in put the NPC on the belt");
  const [npc] = chatters(hand);
  assert.deepEqual([npc.canBeObservedBy(hand.p), npc.canBeObservedBy(beside.p)], [true, false]);
  for (let i = 0; i < 12; i++) World.process();
  assert.deepEqual([timesAdded(hand), textsSent(hand)], [1, 1], "the player who handed in");
  assert.deepEqual([timesAdded(beside), textsSent(beside)], [0, 0], "the player beside them");
  assert.deepEqual([projectiles(hand).length, projectiles(beside).length], [1, 1], "both see the potion");
  assert.equal(chatters(hand).length, 0, "gone after ten ticks");
});

/** Three orders filled at once, with another player at the levers. The first potion carried fills the third order. */
async function threeAtOnce(t) {
  const [MMM, MML] = [1, 3];
  const vars = {};
  [MMM, MMA, MML].forEach((type, order) => {
    vars[Shared.VARBIT.ORDER_TYPE[order]] = type;
    vars[Shared.VARBIT.ORDER_MODIFIER[order]] = Shared.MODIFIER.ALEMBIC;
  });
  const hand = M.actor(t, AT_BELT, { vars, items: [finished(MML), finished(MMM), finished(MMA)] });
  const other = M.actor(t, AT_LEVERS);
  inRealWorld(t, hand, other);
  const xp = t.mock.method(hand.p.getSkillManager(), "addExperiences");
  await M.click(hand, BELT);
  PM.getCoreApi().World.process();
  return { hand, other, xp: xp.mock.calls.map((call) => call.arguments) };
}

test("three potions at once: each viewer is sent one projectile, the first potion's", async (t) => {
  const { hand, other } = await threeAtOnce(t);
  const graphic = PM.getCoreApi().CacheDefinitions.getSpotanimId("mm_conveor_travel_mml");
  assert.match(hand.seen.find((line) => line.includes("You deposit some")), /Marley's moonlight/);
  for (const f of [hand, other]) {
    assert.deepEqual(projectiles(f).map((line) => Number(line.split(" ")[2])), [graphic]);
  }
});

test("three potions at once: all three are paid for", async (t) => {
  const { hand, xp } = await threeAtOnce(t);
  assert.equal(hand.seen.filter((line) => /You deposit some .* and fulfil an order/.test(line)).length, 3);
  assert.deepEqual(Shared.REAGENTS.map((reagent) => Shared.resin(hand.p, reagent)), [84, 14, 14], "60/10/10 and 40% more");
  assert.deepEqual(xp, [[PM.getCoreApi().Skill.HERBLORE, 190 + 215 + 240]]);
  assert.equal(Shared.ordersFulfilled(hand.p), 1, "a hand-in counts once");
  assert.equal(Shared.get(hand.p, Shared.VARBIT.ORDERS_SINCE_HERB), 1);
  assert.equal(hand.p.getInventory().getFreeSlots(), 28);
});
