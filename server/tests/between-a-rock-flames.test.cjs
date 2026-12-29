const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");

before(H.boot);
after(H.shutdown);

// World 512 t3954-3978 and world 307 t4604-4628. The second pan only changes the look target on 307.
const crossings = [
  {
    from: [2390, 4952], wall: [2389, 4952], to: [2388, 4953], angle: 512,
    moves: [[4, 2393, 4953, 500, 232], [4, 2382, 4953, 500, 2], [11, 2382, 4967, 500, 2]],
    looks: [[4, 2373, 4953, 100, 232], [11, 2368, 4960, 100, 2]],
  },
  {
    from: [2356, 4975], wall: [2356, 4974], to: [2357, 4974], angle: 1536,
    moves: [[4, 2354, 4977, 500, 232], [4, 2361, 4971, 500, 2]],
    looks: [[4, 2364, 4967, 100, 232], [11, 2367, 4960, 100, 2]],
  },
];

function visitor(t, from) {
  const f = H.actor(t, { stage: 90, worn: [4567], at: [...from, 0] });
  f.player.getSkillManager().setMaxLevels(H.core.Skill.HITPOINTS, 50, false).setCurrentLevels(H.core.Skill.HITPOINTS, 50, false);
  return f;
}

for (const { from, wall, to, angle, moves, looks } of crossings) {
  test(`diagonal flame wall at ${wall} places and faces the player as the camera follows the leap`, async (t) => {
    const f = visitor(t, from);
    await H.objectOption(f, 5978, wall);
    const jump = H.callsNamed(f, "sendSound").find(({ args }) => args[0] === 1407);
    assert.ok(jump, "fire jump started");
    assert.deepEqual(H.xy(f.player.getLocation()), [...to, 0]);
    assert.equal(f.player.getFacingAngle(), angle);
    const motion = f.player.getForceMovement();
    assert.deepEqual(H.xy(motion.getStart()), [...from, 0]);
    assert.deepEqual(H.xy(motion.getEnd()), [to[0] - from[0], to[1] - from[1], 0]);
    assert.deepEqual([motion.getSpeed(), motion.getReverseSpeed(), motion.getDirection()], [30, 60, angle]);
    H.ticks(f, 23);
    const camera = (name) => H.callsNamed(f, name, jump.tick).map(({ tick, args: [x, y, height, rates] }) => {
      assert.equal(rates.rate, rates.rate2);
      return [tick - jump.tick, x, y, height, rates.rate];
    });
    assert.deepEqual(camera("sendCameraMoveTo"), moves);
    assert.deepEqual(camera("sendCameraLookAt"), looks);
    assert.deepEqual(H.callsNamed(f, "sendCameraReset", jump.tick).map(({ tick }) => tick - jump.tick), [23]);
    assert.equal(f.player.getForceMovement(), null);
    assert.deepEqual(H.xy(f.player.getLocation()), [...to, 0]);
    assert.equal(f.player.getPacketSender().getVarbit(12393), 0);
    assert.equal(f.player.getHitpoints(), 45);
  });
}

const Mine = require("../plugins/quests/betweenarock/Mine.BetweenARock");

async function jumping(t, route = crossings[1], offset = 5) {
  const f = visitor(t, route.from);
  Mine.startTimer(f.player);
  H.ticks(f, 17);
  await H.objectOption(f, route.id ?? 5978, route.wall);
  H.ticks(f, offset);
  assert.ok(f.player.getMovementQueue().isMovementBlocked());
  assert.equal(f.player.getPacketSender().getVarbit(12393), Number(offset > 0));
  if (offset >= 4) assert.equal(f.player.getPacketSender().getCameraState().mode, "controlled");
  return f;
}

function stopped(f, busy = 0, looks = 1) {
  const sender = f.player.getPacketSender();
  assert.equal(sender.getCameraState().mode, "follow");
  assert.equal(H.callsNamed(f, "sendCameraLookAt").length, looks);
  assert.equal(sender.getVarbit(12393), busy);
  assert.equal(f.player.getHitpoints(), 50);
}

for (const name of ["ANCIENT", "LUNAR", "ARCEUUS", "LEVER", "LADDER_UP", "PURO_PURO", "NORMAL", "TELE_TAB", "TELE_SCROLL"]) {
  test(name + " at +5 gives the camera back and leaves busy to the teleport", async (t) => {
    const type = H.core.TeleportType[name];
    const f = await jumping(t, crossings[0]);
    H.core.TeleportHandler.teleport(f.player, new H.core.Location(3222, 3218, 0), type, false);
    H.tick(f);
    stopped(f, Number(!!type.getOptions().busy && f.player.isTeleportingReturn()));
    H.ticks(f, 23);
    stopped(f);
    assert.deepEqual(H.xy(f.player.getLocation()), [3222, 3218, 0]);
    assert.equal(Mine.timeLeft(f.player), 0);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  });
}

test("NORMAL at +22 owns movement and busy through the old landing", async (t) => {
  const f = await jumping(t, crossings[1], 22);
  H.core.TeleportHandler.teleport(f.player, new H.core.Location(3222, 3218, 0), H.core.TeleportType.NORMAL, false);
  H.tick(f);
  assert.ok(f.player.isTeleportingReturn());
  assert.ok(f.player.getMovementQueue().isMovementBlocked());
  stopped(f, 1, 2);
  H.ticks(f, 5);
  stopped(f, 0, 2);
});

test("death at +5 cancels the second pan before respawn", async (t) => {
  const f = await jumping(t);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  H.tick(f);
  assert.equal(f.player.getPacketSender().getCameraState().mode, "follow");
  H.ticks(f, 24);
  assert.equal(H.callsNamed(f, "sendCameraLookAt").length, 1);
  assert.equal(f.player.getPacketSender().getVarbit(12393), 0);
  assert.equal(Mine.timeLeft(f.player), 0);
});

function expectLanding(f, offset, to) {
  const p = f.player;
  let held = true;
  for (let tick = offset; tick < 23; tick++) {
    held &&= p.getMovementQueue().isMovementBlocked();
    assert.equal(p.getHitpoints(), 50);
    H.tick(f);
  }
  assert.deepEqual(H.xy(p.getLocation()), [...to, 0]);
  assert.deepEqual({
    held, blocked: p.getMovementQueue().isMovementBlocked(),
    hp: p.getHitpoints(), busy: p.getPacketSender().getVarbit(12393),
  }, { held: true, blocked: false, hp: 45, busy: 1 });
  assert.equal(p.getPacketSender().getCameraState().mode, "follow");
}

for (const owner of ["bank", "modal", "another busy writer"]) {
  test(owner + " keeps busy without cancelling the landing", async (t) => {
    const f = await jumping(t), p = f.player;
    if (owner === "another busy writer") p.getPacketSender().sendVarbit(12393, 1);
    if (owner === "bank") p.getBank(0).open();
    if (owner === "modal") p.getPacketSender().setBusyModal(true);
    expectLanding(f, 5, crossings[1].to);
    if (owner === "bank") assert.equal(p.getInterfaceId(), 12);
    if (owner === "modal") assert.ok(p.getPacketSender().isBusyModal());
  });
}

test("a modal opened before +1 still owns busy on landing", async (t) => {
  const f = await jumping(t, crossings[1], 0);
  f.player.getPacketSender().setBusyModal(true);
  expectLanding(f, 0, crossings[1].to);
});

const straight = { id: 5977, from: [2389, 4967], wall: [2388, 4967], to: [2387, 4967] };
for (const route of [...crossings, straight]) {
  test(`XP drops Setup from ${route.from} keeps the flame hold and landing hit`, async (t) => {
    const f = await jumping(t, route, 2);
    await H.button(f, 160, 6, { buttonNum: 2, opId: 2 });
    assert.equal(f.player.getInterfaceId(), 137);
    expectLanding(f, 3, route.to);
    assert.ok(f.player.getPacketSender().isBusyModal());
  });
}

test("a replacement obstacle keeps movement and busy past the old landing", async (t) => {
  const f = await jumping(t), p = f.player;
  p.setAttribute("agility.obstacle", 1);
  p.getMovementQueue().setBlockMovement(true);
  p.getPacketSender().sendVarbit(12393, 1);
  H.ticks(f, 24);
  assert.ok(p.getMovementQueue().isMovementBlocked());
  stopped(f, 1);
});

for (const busyVarbit of [false, true]) {
  test(`obstacle with busyVarbit=${busyVarbit} releases movement and permits another jump`, async (t) => {
    const f = await jumping(t), { player } = f;
    const ObstacleRunner = require("../plugins/skills/agility/ObstacleRunner.Agility");
    ObstacleRunner.run({ player }, [{ wait: 30 }], { busyVarbit });
    H.ticks(f, 24);
    assert.ok(player.isLocked());
    assert.ok(player.getMovementQueue().isMovementBlocked());
    stopped(f, Number(busyVarbit));
    H.ticks(f, 10);
    assert.equal(player.isLocked(), false);
    assert.equal(player.getMovementQueue().isMovementBlocked(), false);
    stopped(f);
    await H.objectOption(f, 5978, crossings[1].wall);
    assert.equal(H.callsNamed(f, "sendSound").filter(({ args }) => args[0] === 1407).length, 2);
  });
}

test("a replacement force before +2 survives the original movement callback", async (t) => {
  const f = await jumping(t, crossings[0], 1);
  const force = new H.core.ForceMovement(f.player.getLocation(), new H.core.Location(1, 0, 0), 30, 60, 512, -1);
  f.player.setForceMovement(force);
  H.tick(f);
  assert.equal(f.player.getForceMovement(), force);
  H.ticks(f, 23);
  stopped(f, 0, 0);
});

for (const same of [true, false]) {
  test((same ? "same-tile placement" : "displacement") + " ends the hold and releases the due timer", async (t) => {
    const f = await jumping(t), p = f.player;
    if (same) p.moveTo(p.getLocation().clone());
    else p.setLocation(new H.core.Location(2358, 4974, 0));
    H.ticks(f, 2);
    assert.equal(Mine.timeLeft(p), 775);
    H.ticks(f, 20);
    stopped(f);
    assert.equal(p.getMovementQueue().isMovementBlocked(), false);
  });
}

test("leaving after the first pan permits another crossing on re-entry", async (t) => {
  const f = await jumping(t, crossings[0], 4);
  f.player.moveTo(new H.core.Location(3222, 3218, 0));
  H.ticks(f, 24);
  stopped(f);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  f.player.moveTo(new H.core.Location(...crossings[0].from, 0));
  H.tick(f);
  await H.objectOption(f, 5978, crossings[0].wall);
  assert.equal(H.callsNamed(f, "sendSound").filter(({ args }) => args[0] === 1407).length, 2);
  H.ticks(f, 23);
  assert.equal(f.player.getHitpoints(), 45);
});

test("logout after the first pan retires the visit even when tasks stop", async (t) => {
  const f = await jumping(t);
  f.player.getArea().leave(f.player, true);
  f.player.setRegistered(false);
  stopped(f);
  assert.equal(Mine.timeLeft(f.player), 0);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("removing the helmet just before the second pan exits without another look", async (t) => {
  const f = await jumping(t, crossings[1], 10);
  f.player.getEquipment().setItem(H.core.Equipment.HEAD_SLOT, new H.core.Item(-1, 0));
  H.ticks(f, 20);
  stopped(f);
  assert.deepEqual(H.xy(f.player.getLocation()), [2825, 10171, 0]);
});

test("walk clicks during the hold leave the recorded crossing intact", async (t) => {
  const f = await jumping(t);
  for (let i = 0; i < 3; i++) {
    await f.connection.dispatch([{ type: "move", worldX: 2358, worldY: 4974, modifierFlags: 0, run: false }]);
    H.tick(f);
  }
  H.ticks(f, 15);
  assert.equal(f.player.getHitpoints(), 45);
  assert.equal(H.callsNamed(f, "sendCameraLookAt").length, 2);
});

// On 512 the next decrement is due one tick into the jump, on 307 seven ticks in.
for (const [route, elapsed] of [[crossings[0], 24], [crossings[1], 18]]) {
  test(`helmet countdown waits for the flame landing at ${route.to} and resumes from that tick`, async (t) => {
    const f = visitor(t, route.from);
    Mine.startTimer(f.player);
    H.ticks(f, elapsed - 1);
    await H.objectOption(f, 5978, route.wall);
    const jump = H.callsNamed(f, "sendSound").find(({ args }) => args[0] === 1407);
    assert.equal(jump.tick, elapsed);
    H.ticks(f, 22);
    assert.equal(Mine.timeLeft(f.player), 800);
    H.tick(f);
    assert.equal(Mine.timeLeft(f.player), 775);
    H.ticks(f, 25);
    assert.deepEqual(H.callsNamed(f, "sendVarbit", jump.tick)
      .filter(({ args }) => args[0] === Mine.TIMER_VARBIT)
      .map(({ tick, args }) => [tick - jump.tick, args[1]]), [[23, 775], [48, 750]]);
  });
}

test("with a full inventory, expiry due in flight queues the landing hit before the helmet drops outside", async (t) => {
  const f = visitor(t, crossings[1].from), p = f.player;
  Mine.startTimer(p);
  p.setAttribute("quest.between_a_rock.helmet-time", 25);
  for (let i = 0; i < 28; i++) p.getInventory().add(new H.core.Item(1265, 1), false);
  assert.ok(p.getInventory().isFull());
  H.ticks(f, 17);
  await H.objectOption(f, 5978, crossings[1].wall);
  H.ticks(f, 22);
  assert.equal(Mine.timeLeft(p), 25);
  assert.equal(p.getHitpoints(), 50);
  H.tick(f);
  assert.equal(p.getHitpoints(), 45);
  assert.equal(Mine.timeLeft(p), 0);
  assert.deepEqual(H.xy(p.getLocation()), [2825, 10171, 0]);
  assert.ok(f.messages.some(({ text }) => text.includes("drop your helmet")));
  assert.equal(p.getPacketSender().getCameraState().mode, "follow");
  assert.equal(p.getPacketSender().getVarbit(12393), 0);
});
