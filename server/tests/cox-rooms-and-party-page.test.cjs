// Run after `yarn build`: node --test tests/cox-rooms-and-party-page.test.cjs
// Chambers of Xeric:
// - A crossing (the tightrope, a barrier, tendrils) belongs to the raid's map: it ends with the raider's stay there.
//   So does the climb through a floor's hole.
// - Wiki (Gaining points): every way to gain points has a cap that scales with the party.
// - The party page's settings are the party leader's.
const cox = require("./helpers/cox-party.cjs");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");

const TIGHTROPE = 29750;
const PARTY_PAGE = 507;
const BUTTON = { ADVERTISE: 1, DISBAND: 2, SIZE: 5, SCALING: 8, CHALLENGE: 9, LAYOUT: 10 };

before(() => cox.start());

const xp = ({ player }) => player.getSkillManager().getExperience(cox.core.Skill.AGILITY);

/** A raider at the near end of the rope, the guards out of the way. */
async function atTheRope(t) {
  const { raid, clients } = await cox.party(t, 3, { challenge: true });
  const room = cox.room(raid, "DEATHLY_ROOM");
  const [rope] = room.templateObjects(TIGHTROPE);
  const end = room.farEnd(rope);
  for (const guard of [...room.guards]) room.removeNpc(guard);
  const at = rope.getLocation();
  const walker = clients[1];
  cox.place(walker, new cox.core.Location(at.getX() - Math.sign(end.getX() - at.getX()), at.getY() - Math.sign(end.getY() - at.getY()), at.getZ()));
  return { raid, clients, room, rope, end, walker };
}

test("the tightrope takes a raider to its far end, with the experience", async (t) => {
  const { rope, end, walker } = await atTheRope(t);
  const before = xp(walker);
  await cox.clickObject(walker, rope, "Cross");
  cox.until(() => xp(walker) > before, 40);
  assert.ok(walker.player.getLocation().getDistance(end) <= 1);
  assert.equal(walker.player.__coxBalancing, false);
});

/** A walk click towards a tile, as the client sends it. */
const walkClick = ({ connection }, [x, y], run = false) => connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run }]);

test("a walk click on any tick of the tightrope takes nothing from the crossing", async (t) => {
  for (const back of [false, true]) {
    for (let clicked = 0; clicked <= 12; clicked++) {
      const { raid, rope, end, walker } = await atTheRope(t);
      const { player } = walker;
      const before = xp(walker);
      const at = rope.getLocation();
      const [dx, dy] = [Math.sign(end.getX() - at.getX()), Math.sign(end.getY() - at.getY())];
      const along = () => (player.getLocation().getX() - at.getX()) * dx + (player.getLocation().getY() - at.getY()) * dy;
      const beyond = [end.getX() + dx * 3, end.getY() + dy * 3];
      await cox.clickObject(walker, rope, "Cross");
      cox.until(() => player.__coxCrossing);
      let landed = 0;
      player.__coxCrossing.push(() => { landed++; });
      const why = `clicked ${back ? "back" : "on"} at tick ${clicked}`;
      const start = along();
      let last = start;
      let balanced = false;
      for (let i = 0; i < 30 && player.__coxCrossing; i++) {
        if (i === clicked) await walkClick(walker, back ? [at.getX() - dx, at.getY() - dy] : beyond, !back);
        cox.ticks(1);
        const balancing = player.getSkillAnimation() === 762;
        if (!balancing && !balanced) assert.equal(along(), start, `${why}: held from the click on the rope`);
        if (balancing) {
          balanced = true;
          assert.ok(along() - last === 0 || along() - last === 1, `${why}: a tile a tick, not ${last} to ${along()}`);
          assert.ok(along() <= 9, `${why}: no balancing past the rope`);
        }
        last = along();
      }
      assert.ok(balanced, why);
      assert.equal(landed, 1, `${why}: the hits kept for the far side land`);
      assert.ok(xp(walker) > before, `${why}: the experience`);
      assert.equal(player.getSkillAnimation(), -1, why);
      assert.equal(player.getMovementQueue().isMovementBlocked(), false, `${why}: free to walk`);
      await walkClick(walker, beyond, true);
      cox.ticks(4);
      assert.deepEqual(cox.at(walker).slice(0, 2), beyond, `${why}: walks on`);
      raid.destroy("empty");
      cox.ticks(6);
    }
  }
});

test("the far rope clicked as a crossing ends does not wipe the hits kept from it", async (t) => {
  for (const clicked of [10, 11, 12, 13]) {
    const { raid, room, rope, end, walker } = await atTheRope(t);
    const { player } = walker;
    const far = room.templateObjects(TIGHTROPE).find((object) => object.getLocation().equals(end));
    const landed = [];
    const nearEnd = cox.at(walker);
    const sender = player.getPacketSender();
    const sendSound = sender.sendSound.bind(sender);
    let steps = 0;
    sender.sendSound = (id, ...rest) => {
      if (id === 2495) steps++;
      return sendSound(id, ...rest);
    };
    await cox.clickObject(walker, rope, "Cross");
    cox.until(() => player.__coxCrossing);
    const over = player.__coxCrossing;
    let back = null;
    over.push(() => landed.push(["over", player.getLocation().getDistance(end) <= 1]));
    for (let i = 0; i < 40; i++) {
      if (i === clicked) await cox.clickObject(walker, far, "Cross");
      steps = 0;
      cox.ticks(1);
      assert.ok(steps <= 1, `clicked at tick ${clicked}: ${steps} step sounds in a tick`);
      if (!back && player.__coxCrossing && player.__coxCrossing !== over) {
        back = player.__coxCrossing;
        back.push(() => landed.push(["back", cox.at(walker).join() === nearEnd.join()]));
      }
      // The guards keep their hits in it for as long as the way back lasts.
      if (back && !landed.some(([way]) => way === "back")) assert.equal(player.__coxCrossing, back, `clicked at tick ${clicked}: the way back keeps its own`);
    }
    assert.deepEqual(landed, back ? [["over", true], ["back", true]] : [["over", true]], `clicked at tick ${clicked}: each at its own end`);
    if (clicked >= 12) assert.ok(back, `clicked at tick ${clicked}: went back too`);
    assert.equal(player.__coxCrossing, null);
    assert.equal(player.getMovementQueue().isMovementBlocked(), false);
    raid.destroy("empty");
    cox.ticks(6);
  }
});

test("a raider who dies as the crossing begins stays held by the death until the respawn", async (t) => {
  const { raid, rope, walker } = await atTheRope(t);
  const { player } = walker;
  await cox.clickObject(walker, rope, "Cross");
  cox.until(() => player.__coxCrossing);
  player.setHitpoints(0);
  let dying = 0;
  for (let i = 0; i < 40 && !player.getLocation().equals(raid.respawn); i++) {
    cox.ticks(1);
    if (!player.isDyingReturn() || player.getLocation().equals(raid.respawn)) continue;
    dying++;
    assert.equal(player.getMovementQueue().isMovementBlocked(), true, `held, ${dying} ticks dying`);
    assert.notEqual(player.getSkillAnimation(), 762, "no balancing");
  }
  assert.ok(dying > 2);
  cox.ticks(5);
  assert.ok(player.getLocation().equals(raid.respawn));
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(player.__coxCrossing, null);
});

test("a crossing that begins for a dying raider leaves the death's hold alone", async (t) => {
  const { raid, end, walker } = await atTheRope(t);
  const { player } = walker;
  player.setHitpoints(0);
  cox.until(() => player.isDyingReturn() && player.getMovementQueue().isMovementBlocked());
  const results = [];
  cox.Shared.balanceWalk(player, end, -1, (crossed) => results.push(crossed));
  assert.deepEqual(results, [false]);
  cox.ticks(1);
  assert.equal(player.getLocation().equals(raid.respawn), false, "still dying");
  assert.equal(player.getMovementQueue().isMovementBlocked(), true, "still held");
  cox.until(() => player.getLocation().equals(raid.respawn), 40);
  cox.ticks(5);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
});

test("a crossing goes on when something else cancels the raider's tasks", async (t) => {
  for (const after of [0, 1, 2, 6, 10, 11, 12]) {
    const { raid, end, rope, walker } = await atTheRope(t);
    const { player } = walker;
    const before = xp(walker);
    await cox.clickObject(walker, rope, "Cross");
    cox.until(() => player.__coxCrossing);
    cox.ticks(after);
    cox.core.TaskManager.cancelTasks(player);
    cox.ticks(20);
    assert.ok(player.getLocation().getDistance(end) <= 1, `cancelled after ${after}`);
    assert.equal(player.getSkillAnimation(), -1);
    assert.equal(player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(player.__coxBalancing, false);
    assert.equal(player.__coxCrossing, null);
    assert.ok(xp(walker) > before);
    raid.destroy("empty");
    cox.ticks(6);
  }
});

test("a walk click while crossing Tekton's fire does not leave the raider in it, or held", async (t) => {
  for (const clicked of [0, 1, 2, 3]) {
    const { raid, clients: [, walker] } = await cox.party(t, 2, { challenge: true });
    const { player } = walker;
    const room = cox.room(raid, "TEKTON");
    room.wake();
    cox.until(() => room.fire, 60);
    const { fire } = room;
    cox.place(walker, cox.beside(raid, fire));
    const at = fire.getLocation();
    const side = () => [Math.sign(player.getLocation().getX() - at.getX() - 0.5), Math.sign(player.getLocation().getY() - at.getY() - 0.5)];
    const start = cox.at(walker);
    const from = side();
    await cox.clickObject(walker, fire, cox.core.ObjectDefinition.forPlayer(fire.getId(), player).getInteractions().find(Boolean));
    cox.until(() => player.__coxBalancing);
    cox.ticks(clicked);
    const crossing = player.__coxBalancing;
    await walkClick(walker, start);
    cox.until(() => !player.__coxBalancing);
    if (crossing) assert.notDeepEqual(side(), from, `clicked after ${clicked}: on the other side`);
    assert.equal(player.getMovementQueue().isMovementBlocked(), false);
    raid.destroy("empty");
    cox.ticks(6);
  }
});

test("a raider who is out of the raid stands still outside, wherever they were in it", async (t) => {
  for (const after of [1, 5]) {
    const { raid, rope, walker } = await atTheRope(t);
    const before = xp(walker);
    await cox.clickObject(walker, rope, "Cross");
    cox.until(() => walker.player.__coxBalancing);
    cox.ticks(after);
    await walker.connection.dispatch([{ type: "friends_chat_action", action: { action: "leave" } }]);
    cox.until(() => !raid.map.contains(walker.player.getLocation()));
    const outside = cox.at(walker);
    assert.ok(cox.Shared.onMount(walker.player), "on Mount Quidamortem");
    for (let i = 0; i < 15; i++) {
      cox.ticks(1);
      assert.deepEqual(cox.at(walker), outside);
    }
    assert.equal(xp(walker), before, "no experience for a crossing that wasn't made");
    assert.equal(walker.player.__coxBalancing, false, "free to walk");
    assert.equal(walker.player.getSkillAnimation(), -1);
    assert.equal(walker.player.getMovementQueue().isMovementBlocked(), false);
    raid.destroy("empty");
    cox.ticks(6);
  }
});

test("a raider who leaves the raid as they step off the tightrope gets nothing more of the crossing", async (t) => {
  const { raid, rope, end, walker } = await atTheRope(t);
  const before = xp(walker);
  await cox.clickObject(walker, rope, "Cross");
  cox.until(() => walker.player.__coxBalancing);
  let landed = 0;
  walker.player.__coxCrossing.push(() => { landed++; });
  // Balancing ends as they step off; the experience comes a tick later.
  cox.until(() => !walker.player.__coxBalancing, 40);
  assert.ok(walker.player.getLocation().getDistance(end) <= 1);
  assert.equal(xp(walker), before);
  raid.leave(walker.player);
  cox.ticks(6);
  assert.equal(xp(walker), before);
  assert.equal(landed, 0);
  assert.equal(walker.player.__coxCrossing, null);
});

test("a raider who leaves the raid on the way down a floor's hole ends up outside", async (t) => {
  for (const after of [0, 1, 2, 3, 4]) {
    const { raid, clients } = await cox.party(t, 2);
    const walker = clients[1];
    const room = cox.room(raid, "FLOOR_END_DOWNSTAIRS");
    const [hole] = [29734, 29735, 32542].flatMap((id) => room.templateObjects(id));
    cox.place(walker, cox.beside(raid, hole));
    await cox.clickObject(walker, hole, "Enter");
    cox.ticks(after);
    raid.leave(walker.player);
    cox.ticks(10);
    assert.ok(cox.Shared.onMount(walker.player), `on Mount Quidamortem, left ${after} ticks after the click`);
    assert.equal(raid.map.contains(walker.player.getLocation()), false);
    raid.destroy("empty");
    cox.ticks(6);
  }
});

test("a floor's hole still takes a raider on through the raid", async (t) => {
  const { raid, clients } = await cox.party(t, 2);
  const room = cox.room(raid, "FLOOR_END_DOWNSTAIRS");
  const [hole] = [29734, 29735, 32542].flatMap((id) => room.templateObjects(id));
  cox.place(clients[1], cox.beside(raid, hole));
  await cox.clickObject(clients[1], hole, "Enter");
  cox.until(() => raid.roomAt(clients[1].player.getLocation()) !== room);
  assert.ok(raid.map.contains(clients[1].player.getLocation()));
});

const holeOf = (raid, room) => [29734, 29735, 32542].flatMap((id) => room.templateObjects(id))[0];
/** The raider is put back at the floor's respawn when they die, and carried no further. */
const wokenAt = (walker) => walker.player.getLocation();

test("a raider who dies just after clicking a floor's hole is not carried to the next floor", async (t) => {
  for (const after of [1, 2, 3, 1, 2, 3]) {
    const { raid, clients } = await cox.party(t, 2);
    const walker = clients[1];
    const room = cox.room(raid, "FLOOR_END_DOWNSTAIRS");
    const hole = holeOf(raid, room);
    const next = raid.map.landing(room.record.bound);
    cox.place(walker, cox.beside(raid, hole));
    await cox.clickObject(walker, hole, "Enter");
    cox.ticks(after);
    walker.player.setHitpoints(0);
    cox.ticks(12);
    assert.equal(walker.player.getHitpoints() > 0, true, "alive again");
    assert.equal(wokenAt(walker).equals(next), false, `woke at the respawn, not the next floor (${after} ticks after the click)`);
    raid.destroy("empty");
    cox.ticks(6);
  }
});

test("a raider who dies as they climb the rope up is not carried to the floor above", async (t) => {
  for (const [dies, leaves] of [[true, false], [false, true], [false, false]]) {
    const { raid, clients } = await cox.party(t, 2);
    const walker = clients[1];
    const room = cox.room(raid, "FLOOR_START_UPSTAIRS");
    const rope = [...Array(16).keys()].flatMap((i) => [...raid.map.getChunkObjects(room.record.plane, room.record.gridX * 4 + (i % 4), room.record.gridY * 4 + Math.floor(i / 4))])
      .find((object) => object.getDefinition?.()?.getName?.() === "Rope");
    assert.ok(rope, "the floor's start has a rope");
    const above = raid.map.landing(room.record.bound);
    cox.place(walker, cox.beside(raid, rope));
    require("../plugins/minigames/cox/Raid.ChambersOfXeric").climbRope({ player: walker.player });
    if (dies) walker.player.setHitpoints(0);
    if (leaves) raid.leave(walker.player);
    cox.ticks(12);
    const where = walker.player.getLocation();
    if (dies || leaves) assert.equal(where.equals(above), false, "not carried up");
    else assert.equal(where.equals(above), true, "a normal climb arrives");
    raid.destroy("empty");
    cox.ticks(6);
  }
});

test("a raider who has woken at the respawn climbs through a floor's hole normally", async (t) => {
  const { raid, clients } = await cox.party(t, 2);
  const walker = clients[1];
  const room = cox.room(raid, "FLOOR_END_DOWNSTAIRS");
  const hole = holeOf(raid, room);
  cox.place(walker, cox.beside(raid, hole));
  walker.player.setHitpoints(0);
  cox.until(() => walker.player.getHitpoints() > 0 && !walker.player.isDyingReturn(), 40);
  assert.equal(walker.player.isDyingReturn(), false, "a living raider is never counted as dead");
  cox.place(walker, cox.beside(raid, hole));
  await cox.clickObject(walker, hole, "Enter");
  cox.until(() => raid.roomAt(walker.player.getLocation()) !== room);
  assert.ok(raid.map.contains(walker.player.getLocation()));
  assert.equal(raid.roomAt(walker.player.getLocation()) === room, false);
});
test("a raider who dies on the tightrope gets up at the respawn, off the rope", async (t) => {
  const { raid, rope, walker } = await atTheRope(t);
  const before = xp(walker);
  await cox.clickObject(walker, rope, "Cross");
  cox.until(() => walker.player.__coxBalancing);
  cox.ticks(5);
  cox.Shared.damage(walker.player, 200);
  cox.until(() => walker.player.getLocation().equals(raid.respawn));
  cox.ticks(10);
  assert.ok(walker.player.getLocation().equals(raid.respawn));
  assert.equal(walker.player.__coxBalancing, false);
  assert.equal(walker.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(xp(walker), before);
});

test("the Guardians' and the Vanguards' rooms have a cap on points, larger for a larger party", async (t) => {
  const caps = [];
  for (const size of [1, 3]) {
    const { raid, clients: [{ player }] } = await cox.party(t, size, { challenge: true });
    const guardians = cox.room(raid, "GUARDIANS");
    const total = () => raid.pointsOf(player);
    player.isFinishingDeath = () => false;
    cox.place({ player }, guardians.behind[0]);
    const knocks = (n) => {
      for (let i = 0; i < n; i++) {
        player.getSkillManager().setCurrentLevel(cox.core.Skill.HITPOINTS, 99, true);
        guardians.knockBack(player, 0);
      }
    };
    const from = total();
    knocks(1);
    assert.equal(total() - from, 2 * 38, "38 from each");
    knocks(400);
    const knocked = total();
    knocks(5);
    assert.equal(total(), knocked, "no more past the cap");
    const vanguards = cox.room(raid, "VANGUARD");
    const hitpoints = vanguards.vanguards.reduce((sum, npc) => sum + npc.getMaxHitpoints(), 0);
    assert.equal(vanguards.pointsCap, Math.floor(5 * hitpoints * 1.05));
    vanguards.rise();
    assert.equal(vanguards.vanguards.reduce((sum, npc) => sum + npc.getMaxHitpoints(), 0), hitpoints, "the same hitpoints in every form");
    caps.push([knocked, vanguards.pointsCap]);
    raid.destroy("empty");
    cox.ticks(6);
  }
  assert.ok(caps[1][0] > caps[0][0] && caps[1][1] > caps[0][1]);
});

test("the party page's settings are the leader's; anyone in the channel can read it", async (t) => {
  const { raid, party, clients: [leader, member] } = await cox.party(t, 2, { begin: false });
  const Lobby = require("../plugins/minigames/cox/Lobby.ChambersOfXeric");
  // Nobody inside: the settings are open.
  for (const { player } of [leader, member]) raid.leave(player);
  cox.ticks(6);
  party.raid = null;
  const press = async (client, slot) => {
    Lobby.openParty(client.player, party);
    await client.connection.dispatch([{ type: "dialogue_continue", widgetId: (PARTY_PAGE << 16) | 3, childIndex: slot }]);
    cox.ticks(1);
  };
  const settings = () => [cox.Parties.all().includes(party), party.challenge, party.isAdvertised(), party.layoutPool, party.scaling, party.preferredSize];
  const before = settings();
  for (const slot of Object.values(BUTTON)) {
    await press(member, slot);
    assert.deepEqual(settings(), before, `button ${slot}`);
    assert.equal(member.player.getInterfaceId(), PARTY_PAGE, "the page is still there to read");
  }
  await press(leader, BUTTON.CHALLENGE);
  assert.equal(party.challenge, true);
  await press(leader, BUTTON.ADVERTISE);
  assert.equal(party.isAdvertised(), true);
  await press(leader, BUTTON.DISBAND);
  assert.equal(cox.Parties.all().includes(party), false);
});
