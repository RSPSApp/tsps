// Run after `yarn build`: node --test tests/tfa-finished-rooms.test.cjs
// The Fractured Archive: every member gets out of a finished room, whoever travels on first (by the Alliance Navigator,
// the Blade and the doors), and one who follows later does not take the raid back from its fight. Two real players, real
// clicks. What a member who stayed behind meets is ours: no recording shows one. Also the life of the rooms: whoever is in
// or on the way to one keeps it, and nothing of a raid outlives it.
require("./helpers/with-hub-plugins.cjs")("interface/LootTracker");
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const TFA = "../plugins/minigames/tfa";
const GUARDIAN_AT = [4127, 5574, 0];
const FOLLOW = 1, TRAVEL = 1;
let core, Parties, Raid, Ocellus, Shared;

before(async () => {
  await h.setup([GUARDIAN_AT, [4190, 5600], [4062, 5536], [4190, 5664], [4190, 5536], [4127, 5673], [4127, 5790]]);
  new NpcDefinitionLoader().load();
  core = h.core;
  Parties = require(`${TFA}/Parties.FracturedArchive`);
  Raid = require(`${TFA}/RaidState.FracturedArchive`);
  Ocellus = require(`${TFA}/Ocellus.FracturedArchive`);
  Shared = require(`${TFA}/Shared.FracturedArchive`);
});
after(() => h.teardown());

/** World ticks, with every member's clicks taken in their turn. */
function ticks(all, count) {
  for (let i = 0; i < count; i++) {
    for (const f of all) f.connection.processTurnPackets();
    core.World.process();
  }
}

/** Every room a raid builds, in order, gone or not. */
const built = new WeakMap();
/** `size` players in one raid, in the Guardian's room. */
function group(t, size) {
  const all = Array.from({ length: size }, () => {
    const f = h.actor(t, { at: GUARDIAN_AT, done: [] });
    for (const skill of [core.Skill.HITPOINTS, core.Skill.PRAYER]) f.player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
    f.player.setRegistered(true);
    return f;
  });
  const party = Parties.create(all[0].player);
  party.members.push(...all.slice(1).map(({ player }) => player));
  const raid = Raid.begin(all[0].player);
  const rooms = [];
  built.set(raid, rooms);
  const buildRoom = raid.buildRoom.bind(raid);
  raid.buildRoom = (key) => {
    const room = buildRoom(key);
    if (!rooms.includes(room)) rooms.push(room);
    return room;
  };
  for (const { player } of all) raid.enter(player);
  ticks(all, 10);
  t.after(() => raid.dispose());
  return { all, raid };
}
/** Two players in one raid. */
function pair(t) {
  const { all, raid } = group(t, 2);
  return { all, first: all[0], second: all[1], raid };
}

const roomKey = (f, raid) => raid.member(f.player).roomKey;
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];

async function clickNpc(all, f, npc, clickType) {
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType }]);
  ticks(all, 30);
}
async function clickLoc(all, f, object, option) {
  const id = object.getId();
  const clickType = core.ObjectDefinition.forId(id).getInteractions().indexOf(option) + 1;
  assert.ok(clickType > 0, `${id} offers ${option}`);
  const location = object.getLocation();
  await f.connection.dispatch([{ type: "object_option", id, x: location.getX(), y: location.getY(), clickType }]);
  ticks(all, 30);
}

/** Brings the party to a boss with everything before it beaten. */
function skipTo(all, raid, key, section) {
  raid.challengeStarted();
  raid.section = section;
  for (let beaten = 1; beaten <= section; beaten++) raid.path[beaten] = "east";
  for (const { player } of all) raid.moveTo(player, key);
  ticks(all, 8);
}
const quickDoor = (all, f, room, section, side = "east") => clickLoc(all, f, room.doors[section][side], "Quick-enter");
/** The Archive transporter in front of the room's arena, from the map. */
async function transporter(all, f, room) {
  const id = room.key === "DREADNOTH" ? 63134 : 63087;
  const { x, y, z } = room.def.arrival;
  for (let dx = -16; dx <= 16; dx++) {
    for (let dy = -16; dy <= 16; dy++) {
      const object = core.MapObjects.get(id, new core.Location(x + dx, y + dy, z), null);
      if (object) return clickLoc(all, f, object, "Use");
    }
  }
  assert.fail(`no transporter near ${room.key}'s arrival`);
}

for (const [key, section] of [["BORK", 0], ["EZEKIEL", 0], ["DREADNOTH", 1], ["XARTH", 2]]) {
  test(`both leave ${key}'s room, the one who died in the fight too`, async (t) => {
    const { all, first, second, raid } = pair(t);
    if (key === "EZEKIEL") raid.path[1] = "west";
    skipTo(all, raid, key, section);
    const room = raid.rooms.get(key);
    room.start();
    raid.onPlayerDied(second.player);
    assert.equal(raid.member(second.player).dead, true);
    room.complete();
    ticks(all, 5);
    assert.deepEqual(at(second), [room.def.arrival.x, room.def.arrival.y, room.def.arrival.z], "up again at the entrance");
    first.player.moveTo(Shared.loc(room.def.transporter));
    ticks(all, 2);

    await clickNpc(all, first, room.navigator, FOLLOW);
    assert.equal(roomKey(first, raid), "HUB");
    await transporter(all, second, room);
    assert.deepEqual(at(second), [room.def.transporter.x, room.def.transporter.y, room.def.transporter.z], "into the arena they are in");
    await clickNpc(all, second, room.navigator, FOLLOW);
    assert.equal(roomKey(second, raid), "HUB");
    assert.ok(raid.rooms.get("HUB").hubArea.contains(second.player.getLocation()));
    assert.equal(raid.rooms.has(key), false, "and the room is taken down");
  });
}

/** Wins the boss room `key` for the members in it. */
function win(all, raid, key) {
  const room = raid.rooms.get(key);
  room.start();
  room.complete();
  ticks(all, 5);
  return room;
}
async function followNavigator(all, f, room) {
  f.player.moveTo(Shared.loc(room.def.transporter));
  ticks(all, 2);
  await clickNpc(all, f, room.navigator, FOLLOW);
}
const hub = (raid) => raid.rooms.get("HUB");
const ocellusDoor = (raid) => hub(raid).objects.find((object) => object.getId() === Shared.id("loc", "OCELLUS_DOOR_OPEN"));

test("a member who follows the navigator later does not stop the others' fight, and catches up", async (t) => {
  const { all, first, second, raid } = pair(t);
  skipTo(all, raid, "BORK", 0);
  raid.path[1] = "east";
  const bork = win(all, raid, "BORK");
  await followNavigator(all, first, bork);
  await quickDoor(all, first, hub(raid), 2);
  const dreadnoth = raid.rooms.get("DREADNOTH");
  dreadnoth.start();
  const watcher = h.actor(t, { at: [4128, 5508, 0], done: [] });
  raid.addWatcher(watcher.player);
  ticks([...all, watcher], 8);
  let fought = 0;
  t.mock.method(dreadnoth, "tick", () => { fought++; });

  await followNavigator(all, second, bork);
  assert.equal(roomKey(second, raid), "HUB");
  assert.equal(raid.room, dreadnoth, "the party's room is the fight");
  fought = 0;
  ticks(all, 5);
  assert.equal(fought, 5, "and it goes on");
  assert.equal(raid.statusOf(second.player), Shared.SLOT.AWAY);
  assert.equal(raid.watchers.get(watcher.player).roomKey, "DREADNOTH", "a spectator stays with the fight");

  // Dreadnoth falls while the second member stands in the Nexus: its doors move on with the raid.
  dreadnoth.complete();
  ticks(all, 5);
  await quickDoor(all, second, hub(raid), 3);
  assert.equal(roomKey(second, raid), "XARTH");
  first.player.moveTo(Shared.loc(dreadnoth.def.transporter));
  ticks(all, 2);
  await clickNpc(all, first, dreadnoth.navigator, FOLLOW);
  await quickDoor(all, first, hub(raid), 3);
  assert.equal(roomKey(first, raid), "XARTH");
});

test("a member left in the Guardian's room catches up through the door the party took", async (t) => {
  const { all, first, second, raid } = pair(t);
  const guardian = raid.rooms.get("GUARDIAN");
  guardian.start();
  guardian.complete();
  ticks(all, 10);
  await quickDoor(all, first, guardian, 1);
  assert.equal(roomKey(first, raid), "BORK");
  win(all, raid, "BORK");
  await quickDoor(all, second, guardian, 1);
  assert.equal(roomKey(second, raid), "HUB");
  assert.equal(raid.rooms.get("BORK").isCompleted(), true, "no second Bork");
});

/** Ocellus with a quadrant fallen for each of `shares` of his health, by default in the last one, with nobody hurt on the way. Without `travel` they are there already. */
function finalStand(t, all, raid, shares = [0.7, 0.45, 0.2], travel = true) {
  if (travel) skipTo(all, raid, "OCELLUS", 3);
  const room = raid.rooms.get("OCELLUS");
  for (const name of ["damage", "damageNow"]) t.mock.method(Shared, name, () => {});
  t.mock.method(room, "strike", () => {});
  room.start();
  room.transform();
  ticks(all, 1);
  room.quadrant = "SE";
  room.phaseThree();
  ticks(all, 18);
  for (const share of shares) {
    room.pool = Math.floor(room.poolMax * share);
    ticks(all, 30);
  }
  assert.equal(room.quadrantIndex, shares.length);
  return room;
}
const blade = (room) => [...room.npcs].find((npc) => npc.getId() === core.CacheDefinitions.getNpcId("tfa_blade_npc_vault_entry"));

test("the fighter and the dead both reach the Blade and the vault", async (t) => {
  const { all, first, second, raid } = pair(t);
  const room = finalStand(t, all, raid);
  const corner = Shared.tileOf(room.boss);
  first.player.moveTo(Shared.loc({ x: corner.x + 1, y: corner.y + 4, z: 1 }));
  raid.onPlayerDied(second.player);
  ticks(all, 2);
  const stood = at(first);
  room.fall();
  assert.deepEqual(at(first), stood, "who stands in his quadrant stays there");
  assert.equal(Shared.distanceTo(room.boss, second.player.getLocation()), 1, "the dead get up beside him");
  ticks(all, Ocellus.TIME.BLADE_AFTER_DEATH + 2);
  await clickNpc(all, first, blade(room), TRAVEL);
  assert.equal(roomKey(first, raid), "VAULT");

  await clickNpc(all, second, blade(room), TRAVEL);
  assert.equal(roomKey(second, raid), "VAULT");
  const vault = raid.rooms.get("VAULT");
  for (const { player } of all) assert.ok(vault.loot.has(player.getUsername()), "with their own loot");
});

test("a member who was logged out while Ocellus fell comes back beside the Blade", async (t) => {
  const { all, first, second, raid } = pair(t);
  const room = finalStand(t, all, raid);
  raid.onLogout(second.player);
  room.fall();
  ticks(all, Ocellus.TIME.BLADE_AFTER_DEATH + 2);
  assert.equal(raid.rejoin(second.player), true);
  ticks(all, 2);
  await clickNpc(all, second, blade(room), TRAVEL);
  assert.equal(roomKey(second, raid), "VAULT");
  await clickNpc(all, first, blade(room), TRAVEL);
  assert.equal(roomKey(first, raid), "VAULT");
});

test("a member still in the Nexus once everyone has left Ocellus goes on to the vault", async (t) => {
  const { all, first, second, raid } = pair(t);
  skipTo(all, raid, "HUB", 3);
  await clickLoc(all, first, ocellusDoor(raid), "Quick-enter");
  const room = raid.rooms.get("OCELLUS");
  room.stage = Raid.STAGE.COMPLETED;
  raid.finish();
  raid.moveTo(first.player, "VAULT");
  ticks(all, 8);
  assert.equal(raid.rooms.has("OCELLUS"), false);
  await clickLoc(all, second, ocellusDoor(raid), "Quick-enter");
  assert.equal(roomKey(second, raid), "VAULT");
});

test("who dies in a room the party has left gets up in that room", (t) => {
  const { all, first, second, raid } = pair(t);
  skipTo(all, raid, "HUB", 1);
  raid.moveTo(first.player, "DREADNOTH");
  ticks(all, 8);
  raid.rooms.get("DREADNOTH").start();
  raid.onPlayerDied(second.player);
  assert.equal(raid.member(second.player).dead, false);
  assert.ok(hub(raid).hubArea.contains(second.player.getLocation()));
});

// ------------------------------------------------------------------ the life of a room

const instanceTile = (room, { x, y, z }) => room.worldLoc({ x, y, z });
/** Where one stands to take the Nexus' door onwards from the boss in `section`, and that door. */
function wayOn(raid, section) {
  if (section === 3) return { door: ocellusDoor(raid), option: "Quick-enter", tile: { x: 4126, y: 5619, z: 2 }, next: "OCELLUS" };
  const y = { 1: 5597, 2: 5610 }[section];
  return { door: hub(raid).doors[section + 1].east, option: "Quick-enter", tile: { x: 4139, y: y + 2, z: 2 }, next: { 1: "DREADNOTH", 2: "XARTH" }[section] };
}
const sendLoc = (f, object, option) => f.connection.dispatch([{
  type: "object_option", id: object.getId(), x: object.getLocation().getX(), y: object.getLocation().getY(),
  clickType: core.ObjectDefinition.forId(object.getId()).getInteractions().indexOf(option) + 1,
}]);

// The first member takes the next door on tick 12, the second follows the Navigator up to ten ticks before or after it.
for (const [key, section, side] of [["BORK", 1, "east"], ["EZEKIEL", 1, "west"], ["DREADNOTH", 2, "east"], ["XARTH", 3, "east"]]) {
  test(`whenever the second member leaves ${key}, the next room stands and both get on`, async (t) => {
    for (let offset = -10; offset <= 10; offset++) {
      const { all, first, second, raid } = pair(t);
      const label = `${key}, ${offset} ticks`;
      raid.path[section] = side;
      skipTo(all, raid, key, section - 1);
      raid.path[section] = side;
      const boss = win(all, raid, key);
      await followNavigator(all, first, boss);
      second.player.moveTo(Shared.loc(boss.def.transporter));
      const on = wayOn(raid, section);
      first.player.moveTo(instanceTile(hub(raid), on.tile));
      ticks(all, 2);
      for (let tick = 0; tick < 45; tick++) {
        if (tick === 12) await sendLoc(first, on.door, on.option);
        if (tick === 12 + offset) await second.connection.dispatch([{ type: "npc_option", index: boss.navigator.getIndex(), clickType: FOLLOW }]);
        ticks(all, 1);
      }
      assert.deepEqual([roomKey(first, raid), roomKey(second, raid)], [on.next, "HUB"], label);
      const next = raid.rooms.get(on.next);
      assert.equal((next.boss ?? next.figure).isRegistered(), true, `${label}: the boss is in the world`);
      assert.equal(hub(raid).hubArea.isDestroyed(), false, `${label}: the Nexus stands`);

      const also = wayOn(raid, section);
      await clickLoc(all, second, also.door, also.option);
      assert.equal(roomKey(second, raid), on.next, `${label}: the second gets on too`);
      const rooms = built.get(raid);
      assert.equal(rooms.filter((room) => room.key === on.next).length, 1, `${label}: one ${on.next}`);
      assert.ok(rooms.filter((room) => room.key === "HUB" && !room.destroyed).length <= 1, `${label}: one Nexus at a time`);
      raid.dispose();
      for (const f of all) f.player.moveTo(new core.Location(...GUARDIAN_AT));
      ticks(all, 1);
    }
  });
}

test("a room goes once nobody is in it or on the way to it, whoever leaves last and however", async (t) => {
  const { all, first, second, raid } = pair(t);
  skipTo(all, raid, "BORK", 0);
  raid.path[1] = "east";
  const bork = win(all, raid, "BORK");
  await followNavigator(all, first, bork);
  assert.equal(bork.destroyed, false, "the second is still there");
  raid.onLogout(second.player);
  assert.equal(bork.destroyed, true);
  assert.equal(core.TaskManager.hasActiveTask(bork.taskKey), false);
  assert.equal(raid.over, false);
});

test("the Nexus stands until its last spectator has followed the party", (t) => {
  const { all, first, second, raid } = pair(t);
  skipTo(all, raid, "HUB", 1);
  const watcher = h.actor(t, { at: [4128, 5508, 0], done: [] });
  raid.addWatcher(watcher.player);
  ticks([...all, watcher], 8);
  const nexus = hub(raid);
  for (const { player } of [first, second]) raid.moveTo(player, "DREADNOTH");
  ticks([...all, watcher], 5);
  assert.deepEqual([roomKey(first, raid), roomKey(second, raid)], ["DREADNOTH", "DREADNOTH"]);
  assert.equal(watcher.player.getArea(), nexus.hubArea);
  assert.equal(nexus.destroyed, false, "the spectator is still inside");
  ticks([...all, watcher], 8);
  assert.equal(watcher.player.getArea(), raid.area);
  assert.equal(nexus.hubArea.isDestroyed(), true);
});

/** Nothing that the raid built is left: rooms, areas, NPCs, locs or tasks. */
function assertNothingLeft(raid, label) {
  assert.equal(raid.over, true, `${label}: over`);
  assert.equal(raid.area.isDestroyed(), true, `${label}: its area`);
  for (const room of built.get(raid)) {
    assert.equal(room.destroyed, true, `${label}: ${room.key}`);
    if (room.hubArea) assert.equal(room.hubArea.isDestroyed(), true, `${label}: the Nexus' instance`);
    assert.equal(core.TaskManager.hasActiveTask(room.taskKey), false, `${label}: ${room.key}'s tasks`);
  }
  const left = [...core.World.getNpcs()].filter((npc) => npc?.__tfaRoom?.raid === raid && npc.isRegistered());
  assert.deepEqual(left.map((npc) => npc.getId()), [], `${label}: NPCs`);
  const areas = [raid.area, ...built.get(raid).map(({ hubArea }) => hubArea)].filter(Boolean);
  for (const locs of [core.World.getObjects(), core.World.getRemovedObjects()]) {
    assert.equal([...locs].filter((object) => areas.includes(object.getPrivateArea())).length, 0, `${label}: locs`);
  }
  assert.equal(Raid.raids.has(raid.id), false, `${label}: the raid`);
}
/** One member fights Dreadnoth and the other stands in the Nexus. */
function split(t) {
  const { all, first, second, raid } = pair(t);
  skipTo(all, raid, "HUB", 1);
  raid.moveTo(first.player, "DREADNOTH");
  ticks(all, 8);
  return { all, first, second, raid, dreadnoth: raid.rooms.get("DREADNOTH") };
}
const ENDS = {
  "a wipe with someone in the Nexus": ({ all, first, raid, dreadnoth }) => {
    dreadnoth.start();
    raid.onPlayerDied(first.player);
    ticks(all, 10);
  },
  "both giving up": ({ all, first, second, raid }) => {
    raid.abandon(first.player);
    ticks(all, 6);
    assert.equal(raid.over, false);
    raid.abandon(second.player);
    ticks(all, 6);
  },
  "both logging out, as a shutdown does": ({ all, first, second }) => {
    for (const { player } of [first, second]) player.getArea().leave(player, true);
    ticks(all, 3);
  },
  "the last one logging out between two rooms": ({ all, first, second, raid }) => {
    first.player.getArea().leave(first.player, true);
    raid.moveTo(second.player, "DREADNOTH");
    ticks(all, 2);
    second.player.getArea().leave(second.player, true);
    ticks(all, 8);
  },
  "both taken out some other way": ({ all, first, second }) => {
    for (const { player } of [first, second]) player.moveTo(new core.Location(3222, 3218, 0));
    ticks(all, 4);
  },
  "the vault's Rift, one after the other": ({ all, first, second, raid }) => {
    raid.moveTo(first.player, "VAULT");
    raid.moveTo(second.player, "VAULT");
    ticks(all, 8);
    for (const { player } of [first, second]) {
      raid.rooms.get("VAULT").leave(player);
      ticks(all, 6);
    }
  },
};
for (const [label, end] of Object.entries(ENDS)) {
  test(`nothing of a raid outlives ${label}`, (t) => {
    const raidOfTwo = split(t);
    end(raidOfTwo);
    ticks(raidOfTwo.all, 3);
    assertNothingLeft(raidOfTwo.raid, label);
  });
}

test("\"Yes.\" at a door after the boss behind it has fallen leads on, and builds no second one", async (t) => {
  const { all, first, second, raid } = pair(t);
  const guardian = raid.rooms.get("GUARDIAN");
  guardian.start();
  guardian.complete();
  ticks(all, 10);
  await clickLoc(all, second, guardian.doors[1].east, "Enter");
  assert.deepEqual(core.MultiChatboxPrompt.getPending(second.player)?.options, ["Yes.", "No."]);
  await quickDoor(all, first, guardian, 1);
  const bork = win(all, raid, "BORK");
  await followNavigator(all, first, bork);
  await h.choose(second, "Yes.");
  ticks(all, 10);
  assert.equal(roomKey(second, raid), "HUB");
  assert.equal(built.get(raid).filter(({ key }) => key === "BORK").length, 1);
});

test("his last quadrant stands when Ocellus falls while it was about to go", (t) => {
  const { all, first, raid } = pair(t);
  const room = finalStand(t, all, raid, [0.7]);
  const key = room.current;
  room.pool = Math.floor(room.poolMax * 0.45);
  ticks(all, 2);
  assert.equal(room.destroying, true);
  room.fall();
  ticks(all, 40);
  assert.equal(room.collapsed.includes(key), false);
  const corner = Shared.tileOf(room.boss);
  assert.equal(core.RegionManager.blocked(Shared.loc({ x: corner.x - 1, y: corner.y, z: 1 }), raid.area), false, "one can still stand there");
  assert.equal(roomKey(first, raid), "OCELLUS");
});

const banked = (f, id) => f.player.getBanks().reduce((sum, bank) => sum + (bank?.getAmount?.(id) ?? 0), 0);
test("giving up behind the vault banks the loot that is already rolled", async (t) => {
  const { all, first, second, raid } = pair(t);
  const guardian = raid.rooms.get("GUARDIAN");
  guardian.start();
  guardian.complete();
  ticks(all, 10);
  raid.section = 3;
  raid.moveTo(first.player, "VAULT");
  const vault = raid.rooms.get("VAULT");
  const prize = core.ItemIdentifiers.RONDACHE;
  Object.assign(vault.loot.get(second.player.getUsername()), { entries: [{ id: prize, amount: 1 }], pet: null });
  ticks(all, 8);

  // The Passageway out of the Guardian's room, with its warning and question.
  second.player.moveTo(Shared.loc({ x: 4124, y: 5571, z: 0 }));
  ticks(all, 2);
  await clickLoc(all, second, guardian.exit, "Exit");
  await h.continueLine(second);
  await h.choose(second, "Yes, abandon the raid.");
  ticks(all, 8);
  assert.equal(raid.hasMember(second.player), false);
  assert.equal(banked(second, prize), 1);
  assert.equal(second.player.getAttribute("loot-tracker:next-key"), undefined, "automatic delivery does not add a tracker entry");
  assert.ok(second.messages.some(({ text }) => text === "Your unclaimed rewards from the Archive have been sent to your bank."));
  assert.equal(vault.loot.has(second.player.getUsername()), false, "and once only");
});

test("giving up before anyone has reached the vault gives nothing", (t) => {
  const { all, second, raid } = pair(t);
  skipTo(all, raid, "HUB", 3);
  raid.abandon(second.player);
  ticks(all, 8);
  assert.equal(raid.hasMember(second.player), false);
  assert.equal(second.messages.some(({ text }) => /unclaimed rewards/.test(text)), false);
});

// ------------------------------------------------------------------ logging out and in, and wipes

/** A real logout: the areas' and plugins' hooks, then the player's tasks end and they leave the world. */
function logout(f) {
  f.player.onLogout();
  core.World.getPlayers().remove(f.player);
}
/** Logged in again: a new player with what the last one was saved with. */
function login(t, f) {
  const old = f.player;
  const g = h.actor(t, { at: at(f), done: [] });
  g.player.setUsername(old.getUsername());
  g.player.setRegistered(true);
  g.player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  for (const item of old.getInventory().getValidItems()) g.player.getInventory().add(item, false);
  g.player.setAttribute(Raid.ATTR_LOGOUT, old.getAttribute(Raid.ATTR_LOGOUT));
  Object.assign(f, { player: g.player, connection: g.connection, messages: g.messages, calls: g.calls });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
}
const names = (players) => players.map((player) => player.getUsername());
const held = (f) => f.player.getMovementQueue().isMovementBlocked();
/** Out of the raid in front of the Archive, and able to walk. */
async function assertFree(all, f, raid, label) {
  assert.equal(raid.over, true, `${label}: over`);
  assert.equal(Raid.raidOf(f.player), null, `${label}: in no raid`);
  assert.equal(Shared.inLobby(f.player.getLocation()), true, `${label}: in the lobby, at ${at(f)}`);
  assert.equal(held(f), false, `${label}: not held`);
  const [x, y] = at(f);
  await f.connection.dispatch([{ type: "move", worldX: x, worldY: y - 2, modifierFlags: 0, run: false }]);
  ticks(all, 4);
  assert.deepEqual(at(f).slice(0, 2), [x, y - 2], `${label}: walks`);
}
const WORN = ["RUNE_PLATEBODY", "RUNE_PLATELEGS", "RUNE_FULL_HELM", "RUNE_KITESHIELD", "RUNE_SCIMITAR"];

test("whenever someone logs in around a wipe, they get out and lose what it costs", async (t) => {
  for (let after = 0; after <= 7; after++) {
    const { all, first, second, raid } = pair(t);
    const label = `${after} ticks after the last death`;
    skipTo(all, raid, "DREADNOTH", 1);
    raid.room.start();
    for (const name of WORN) second.player.getInventory().add(new core.Item(core.ItemIdentifiers[name], 1), false);
    logout(second);
    raid.onPlayerDied(first.player);
    ticks([first], after);
    login(t, second);
    ticks(all, 12);
    await assertFree(all, second, raid, label);
    assert.equal(second.player.getInventory().getValidItems().length, 3, `${label}: keeps three items`);
    assertNothingLeft(raid, label);
  }
});

test("whoever is between two rooms when the party is wiped can move again", async (t) => {
  for (let after = 0; after <= 4; after++) {
    const { all, first, second, raid } = pair(t);
    const label = `a door ${after} ticks after the last death`;
    skipTo(all, raid, "HUB", 1);
    raid.moveTo(first.player, "DREADNOTH");
    second.player.moveTo(instanceTile(hub(raid), { x: 4139, y: 5599, z: 2 }));
    ticks(all, 8);
    const door = hub(raid).doors[2].east;
    raid.room.start();
    raid.onPlayerDied(first.player);
    ticks(all, after);
    await sendLoc(second, door, "Quick-enter");
    let between = false;
    for (let tick = 0; tick < 15; tick++) {
      ticks(all, 1);
      between ||= raid.members.get(second.player)?.moving === true;
    }
    if (after <= 2) assert.equal(between, true, `${label}: on the way`); // Later, the wipe moves them first.
    await assertFree(all, second, raid, label);
  }
});

test("leaving between two rooms does not free a player whom their death holds", (t) => {
  const { all, second, raid } = pair(t);
  skipTo(all, raid, "HUB", 1);
  raid.moveTo(second.player, "DREADNOTH");
  second.player.setHitpoints(0);
  ticks(all, 1);
  assert.equal(raid.member(second.player).moving, true);
  raid.remove(second.player);
  assert.equal(held(second), true);
  ticks(all, 8);
  assert.equal(held(second), false, "their death lets go");
});

/** A raid whose second member logged out before `key`'s fight and is back `late` ticks into it. */
function backInFight(t, key, section, late) {
  const f = pair(t);
  const { all, first, second, raid } = f;
  raid.path[1] = key === "EZEKIEL" ? "west" : "east";
  if (key !== "GUARDIAN") skipTo(all, raid, key, section);
  logout(second);
  ticks([first], 2);
  const room = raid.rooms.get(key);
  room.start();
  ticks([first], late);
  return { ...f, room, boss: room.boss ?? room.guardian ?? room.bork ?? room.ezekiel };
}
for (const [key, section] of [["GUARDIAN", 0], ["BORK", 0], ["EZEKIEL", 0], ["DREADNOTH", 1], ["XARTH", 2], ["OCELLUS", 3]]) {
  test(`a member who returns during ${key}'s fight is in it, at the strength it started with`, (t) => {
    const { all, first, second, raid, room, boss } = backInFight(t, key, section, 3);
    const before = [room.size, raid.smallestSize, boss.getMaxHitpoints()];
    assert.deepEqual(names(room.fighters()), names([first.player]));
    login(t, second);
    assert.deepEqual(names(room.fighters()), names([first.player, second.player]));
    assert.equal(raid.member(second.player).dead, false);
    assert.deepEqual([room.size, raid.smallestSize, boss.getMaxHitpoints()], before);
    ticks(all, 1);
    raid.onPlayerDied(first.player);
    ticks(all, 3);
    assert.equal(raid.failing, false, "the fight goes on with them");
    raid.onPlayerDied(second.player);
    ticks(all, 8);
    assert.equal(raid.over, true, "and ends with them");
  });
}

test("Dreadnoth goes for a member who returned during the fight", (t) => {
  const { all, first, second, raid, room } = backInFight(t, "DREADNOTH", 1, 3);
  login(t, second);
  ticks(all, 1);
  for (const { player } of all) player.moveTo(Shared.loc(room.def.transporter));
  const struck = new Set();
  t.mock.method(room, "strike", (boss, player) => struck.add(player));
  ticks(all, 60);
  assert.deepEqual([struck.has(first.player), struck.has(second.player)], [true, true]);
  assert.equal(raid.over, false);
});

test("who logs out during a fight still watches it on their return", (t) => {
  const { all, second, raid } = pair(t);
  skipTo(all, raid, "DREADNOTH", 1);
  raid.room.start();
  logout(second);
  login(t, second);
  assert.equal(raid.member(second.player).dead, true);
  assert.equal(raid.room.fighters().includes(second.player), false);
});

for (const died of [false, true]) {
  test(`who logs out ${died ? "dead " : ""}in a fight that the others win is up again in the next one`, (t) => {
    const { all, first, second, raid } = pair(t);
    skipTo(all, raid, "BORK", 0);
    const bork = raid.room;
    bork.start();
    if (died) raid.onPlayerDied(second.player);
    logout(second);
    // Back in the same fight, they watch it, however often they go.
    login(t, second);
    assert.equal(raid.member(second.player).dead, true);
    logout(second);
    bork.complete();
    ticks([first], 5);
    raid.path[1] = "east";
    raid.moveTo(first.player, "DREADNOTH");
    ticks([first], 8);
    raid.room.start();

    login(t, second);
    assert.equal(roomKey(second, raid), "DREADNOTH");
    assert.equal(raid.member(second.player).dead, false);
    assert.deepEqual(names(raid.room.fighters()), names([first.player, second.player]));
    // A logout in this fight counts for this one.
    logout(second);
    login(t, second);
    assert.equal(raid.member(second.player).dead, true);
    assert.deepEqual(names(raid.room.fighters()), names([first.player]));
  });
}

// ------------------------------------------------------------------ late at Ocellus

/** Who each of his attacks has hurt since. */
function hurt(t, room) {
  const players = new Set();
  for (const name of ["damage", "damageNow"]) t.mock.method(Shared, name, (player) => players.add(player));
  t.mock.method(room, "strike", (npc, player) => players.add(player));
  return players;
}
/** Both ways to arrive late: back from a logout, or through the door of the Nexus. */
const LATE = {
  "comes back": {
    away: ({ second }) => logout(second),
    arrive: async ({ t, second }) => login(t, second),
  },
  "follows through the door": {
    away: () => {},
    arrive: async ({ all, second, raid }) => {
      second.player.moveTo(instanceTile(hub(raid), { x: 4126, y: 5619, z: 2 }));
      ticks(all, 2);
      await sendLoc(second, ocellusDoor(raid), "Quick-enter");
      ticks(all, 8);
    },
  },
};
/** Ocellus with one fighter and one who is away, in his third phase or `shares` later. */
function oneAtOcellus(t, way, shares) {
  const f = { t, ...pair(t) };
  const { all, first, second, raid } = f;
  skipTo(all, raid, "HUB", 3);
  way.away(f);
  raid.moveTo(first.player, "OCELLUS");
  ticks([first, ...(second.player.isRegistered() ? [second] : [])], 8);
  f.room = finalStand(t, [first], raid, shares, false);
  return f;
}
for (const [how, way] of Object.entries(LATE)) {
  for (const [when, shares] of [["third phase", []], ["final stand", [0.7, 0.45, 0.2]]]) {
    test(`who ${how} in Ocellus' ${when} waits at the entrance, out of the fight, and leaves with the others`, async (t) => {
      const f = oneAtOcellus(t, way, shares);
      const { all, first, second, raid, room } = f;
      await way.arrive(f);
      assert.equal(roomKey(second, raid), "OCELLUS");
      assert.deepEqual(names(room.fighters()), names([first.player]));
      assert.equal(raid.area.canAttack(second.player, room.boss), false, "no attack of theirs");
      assert.notEqual(raid.area.canAttack(first.player, room.boss), false);
      // As far to his side as the entrance goes, where his quadrants' numbers would count them in.
      const east = room.current.endsWith("E");
      second.player.moveTo(Shared.loc({ x: east ? 4130 : 4124, y: 5656, z: 1 }));
      const players = hurt(t, room);
      ticks(all, 60);
      assert.equal(players.has(first.player), true);
      assert.equal(players.has(second.player), false, "no attack of his");

      room.fall();
      assert.equal(Shared.distanceTo(room.boss, second.player.getLocation()), 1, "beside him");
      ticks(all, Ocellus.TIME.BLADE_AFTER_DEATH + 2);
      for (const member of [second, first]) {
        await clickNpc(all, member, blade(room), TRAVEL);
        assert.equal(roomKey(member, raid), "VAULT");
      }
    });
  }
  test(`who ${how} in Ocellus' third phase does not keep the party from a wipe, and loses nothing in it`, async (t) => {
    const f = oneAtOcellus(t, way, []);
    const { all, first, second, raid } = f;
    await way.arrive(f);
    for (const name of WORN) second.player.getInventory().add(new core.Item(core.ItemIdentifiers[name], 1), false);
    raid.onPlayerDied(first.player);
    ticks(all, 8);
    await assertFree(all, second, raid, how);
    assert.equal(second.player.getInventory().getValidItems().length, WORN.length);
  });
}

test("who comes back to Ocellus while the floor goes is out of the fight already", (t) => {
  const { all, first, second, room } = backInFight(t, "OCELLUS", 3, 3);
  hurt(t, room);
  room.transform();
  ticks([first], 1);
  room.quadrant = "SE";
  room.phaseThree();
  ticks([first], 10);
  login(t, second);
  ticks(all, 10);
  assert.deepEqual(names(room.fighters()), names([first.player]));
});

test("a fighter on the way in as the floor goes is taken along to his first quadrant", async (t) => {
  for (const key of ["SE", "SW", "NW", "NE"]) {
    for (const [x, y] of [[4127, 5656], [4124, 5656], [4130, 5656], [4127, 5659], [4127, 5661]]) {
      const { all, first, second, raid, room } = backInFight(t, "OCELLUS", 3, 3);
      login(t, second);
      hurt(t, room);
      ticks(all, 1);
      room.transform();
      ticks(all, 1);
      room.quadrant = key;
      second.player.moveTo(Shared.loc({ x, y, z: 1 }));
      room.phaseThree();
      ticks(all, 12);
      const tile = Shared.tileOf(second.player);
      const label = `${x},${y} to ${key}, at ${at(second)}`;
      assert.equal(Ocellus.inArena(tile), true, label);
      assert.equal(Ocellus.p3Quadrant(tile), key, label);
      const free = { x: key.endsWith("E") ? 4133 : 4121, y: key.startsWith("N") ? 5679 : 5667 };
      await second.connection.dispatch([{ type: "move", worldX: free.x, worldY: free.y, modifierFlags: 0, run: false }]);
      ticks(all, 14);
      assert.deepEqual(at(second), [free.x, free.y, 1], `${label}: walks`);
      assert.deepEqual(names(room.fighters()), names([first.player, second.player]), label);
      raid.dispose();
      for (const f of all) f.player.moveTo(new core.Location(...GUARDIAN_AT));
      ticks(all, 1);
    }
  }
});

// ------------------------------------------------------------------ the lobby's Loot Wheelbarrow

const looksFull = (f) => f.player.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId("tfa_has_claimable_loot")) === 1;
const OUT_OF_THE_VAULT = {
  "the Rift": ({ raid, second }) => raid.rooms.get("VAULT").leave(second.player),
  "giving up": ({ raid, second }) => raid.abandon(second.player),
  "a logout": ({ second }) => logout(second),
  "some other way": ({ second }) => second.player.moveTo(new core.Location(3222, 3218, 0)),
};
for (const [label, leave] of Object.entries(OUT_OF_THE_VAULT)) {
  test(`the lobby's wheelbarrow is empty once ${label} out of the vault has banked the loot`, (t) => {
    const f = pair(t);
    skipTo(f.all, f.raid, "VAULT", 3);
    const prize = core.ItemIdentifiers.RONDACHE;
    f.raid.rooms.get("VAULT").loot.set(f.second.player.getUsername(), { entries: [{ id: prize, amount: 1 }], unique: null, pet: null });
    assert.equal(looksFull(f.second), true, "owed in the chest");
    leave(f);
    ticks(f.all, 6);
    assert.equal(banked(f.second, prize), 1);
    assert.equal(looksFull(f.second), false);
  });
}

/** `size` players in the lobby, in one party with a raid that nobody has entered. */
function waiting(t, size) {
  const all = Array.from({ length: size }, () => h.actor(t, { at: [4128, 5559, 0], done: [] }));
  for (const { player } of all) player.setRegistered(true);
  ticks(all, 1);
  const party = Parties.create(all[0].player);
  party.members.push(...all.slice(1).map(({ player }) => player));
  const raid = Raid.begin(all[0].player);
  built.set(raid, []);
  t.after(() => raid.dispose());
  return { all, raid };
}

test("a logout during the fade into the Archive ends the raid", (t) => {
  const { all: [only], raid } = waiting(t, 1);
  raid.enter(only.player);
  built.get(raid).push(raid.room);
  ticks([only], 1);
  logout(only);
  assertNothingLeft(raid, "alone");
});

test("a logout during the fade into the Archive leaves the raid to the others", (t) => {
  const { all: [first, second, third], raid } = waiting(t, 3);
  raid.enter(first.player);
  built.get(raid).push(raid.room);
  ticks([first, second, third], 10);
  raid.enter(second.player);
  raid.enter(third.player);
  ticks([first, second, third], 1);
  logout(second);
  ticks([first, third], 10);
  assert.deepEqual(names(raid.players), names([first.player, third.player]));
  assert.equal(raid.slotOf(third.player), 1, "their HUD slot goes too");
  assert.equal(roomKey(third, raid), "GUARDIAN");
  login(t, second);
  assert.equal(Parties.partyOf(second.player) ?? null, null);
  for (const f of [first, third]) logout(f);
  assertNothingLeft(raid, "both out");
});

// ------------------------------------------------------------------ spectators on the way

const spectator = (t) => h.actor(t, { at: [4128, 5559, 0], done: [] });
const SPECTATOR_LEAVES = { "by the HUD": (raid, f) => raid.removeWatcher(f.player), "by logging out": (raid, f) => logout(f) };
for (const [how, leave] of Object.entries(SPECTATOR_LEAVES)) {
  test(`the Nexus goes when its last spectator leaves ${how} while following the party`, (t) => {
    const { all, raid } = pair(t);
    skipTo(all, raid, "HUB", 1);
    const watcher = spectator(t);
    raid.addWatcher(watcher.player);
    ticks([...all, watcher], 8);
    const nexus = hub(raid);
    for (const { player } of all) raid.moveTo(player, "DREADNOTH");
    ticks([...all, watcher], 5);
    assert.equal(nexus.destroyed, false, "they are still inside");
    leave(raid, watcher);
    assert.equal(nexus.hubArea.isDestroyed(), true);
    assert.equal(raid.watchers.size, 0);
  });
}

test("a spectator who logs out on the way in is gone", (t) => {
  const { all, raid } = pair(t);
  const watcher = spectator(t);
  ticks([...all, watcher], 1);
  raid.addWatcher(watcher.player);
  ticks([...all, watcher], 1);
  logout(watcher);
  ticks(all, 8);
  assert.equal(raid.watchers.size, 0);
  assert.equal(raid.area.getPlayers().includes(watcher.player), false);
});

test("a room stands for a spectator on the way in when its last member leaves", async (t) => {
  const { all, first, second, raid } = pair(t);
  skipTo(all, raid, "BORK", 0);
  raid.path[1] = "east";
  const bork = win(all, raid, "BORK");
  await followNavigator(all, first, bork);
  const nexus = hub(raid);
  const watcher = spectator(t);
  raid.addWatcher(watcher.player);
  raid.moveTo(first.player, "DREADNOTH");
  ticks([...all, watcher], 2);
  logout(first);
  ticks([second, watcher], 4);
  assert.equal(nexus.hubArea.isDestroyed(), false);
  assert.equal(watcher.player.getArea(), nexus.hubArea);

  // The second catches up with the party's room, and the spectator follows them out.
  raid.moveTo(second.player, "DREADNOTH");
  ticks([second, watcher], 12);
  assert.equal(watcher.player.getArea(), raid.area);
  assert.equal(nexus.hubArea.isDestroyed(), true);
});

// ------------------------------------------------------------------ vault rewards

/** The guardian won and the party past Ocellus, with the first member gone on to the vault. */
function toVault(all, first, raid) {
  const guardian = raid.rooms.get("GUARDIAN");
  guardian.start();
  guardian.complete();
  ticks(all, 10);
  raid.section = 3;
  raid.moveTo(first.player, "VAULT");
  ticks(all, 8);
  return raid.rooms.get("VAULT");
}

for (const [kind, roll] of [["personal", 0.5], ["unique", 0]]) {
  test(`searching the ${kind} vault chest sends one Archive loot tracker entry`, async (t) => {
    const { all, raid } = group(t, 1);
    const [first] = all;
    const { player, connection } = first;
    const random = t.mock.method(Math, "random", () => roll);
    const vault = toVault(all, first, raid);
    random.mock.restore();
    const loot = vault.loot.get(player.getUsername());
    const personal = vault.chests.get(0).npc;
    const sender = t.mock.method(player.getPacketSender(), "sendClientScript");
    const recorded = () => sender.mock.calls.map(({ arguments: args }) => args)
      .filter(([script]) => script === 7193 || script === 7194);
    const chestInits = () => sender.mock.calls.filter(({ arguments: [script, component] }) =>
      script === 149 && component === Shared.id("component", "CHEST_ITEMS")).length;
    const click = (npc, option) => {
      const clickType = npc.getCurrentDefinition(player).getActions().indexOf(option) + 1;
      assert.ok(clickType > 0, `the chest offers ${option}`);
      return clickNpc(all, first, npc, clickType);
    };

    await click(personal, "Open");
    assert.deepEqual(recorded(), [], "opening the lid does not reveal rewards");
    let chest = personal;
    if (kind === "unique") {
      assert.ok(loot.pet, "the roll also awards Orion separately");
      await click(personal, "Search");
      assert.deepEqual(recorded(), [], "the personal Rift points the player to the unique chest");
      chest = vault.uniqueChest;
      await click(chest, "Open");
      assert.deepEqual(recorded(), []);
    }
    await click(chest, "Search");
    assert.equal(chestInits(), 1, "Search reveals the chest's rewards");
    const entries = [
      [7193, 63298, 1, 3, -1],
      ...loot.entries.map(({ id, amount }) => [7194, 63298, 1, id, amount]),
    ];
    assert.deepEqual(recorded(), entries);
    assert.equal(core.CacheDefinitions.getObject(63298).name, "The Fractured Archive");

    await connection.dispatch([{ type: "interface_close" }]);
    ticks(all, 2);
    await click(chest, "Search");
    assert.equal(chestInits(), 2, "the chest interface opened again");
    assert.deepEqual(recorded(), entries, "reopening does not add another entry");
  });
}

const ownChest = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === Shared.named("varbit", "tfa_vault_own_chest")).map(({ args }) => args[1]);

test("a member logged out as the party reaches the vault has their own loot and chest when they come back", (t) => {
  const { all, first, second, raid } = pair(t);
  logout(second);
  const vault = toVault([first], first, raid);
  assert.equal(vault.loot.has(second.player.getUsername()), false, "nothing rolled while away");
  assert.ok(vault.chests.has(1), "their chest stands");

  login(t, second);
  ticks([first, second], 4);
  assert.equal(roomKey(second, raid), "VAULT");
  assert.ok(vault.loot.has(second.player.getUsername()), "rolled on their return");
  assert.equal(vault.loot.get(second.player.getUsername()).unique, null, "the unique was the others'");
  assert.deepEqual(ownChest(second), [2], "slot 2's chest shows as theirs");
  vault.open(second.player, vault.chests.get(1).npc);
  assert.equal(vault.chests.get(1).open, true, "and opens for them");
});

test("a member who logs out in the vault is not rolled again when they come back", (t) => {
  const { all, first, second, raid } = pair(t);
  const vault = toVault(all, first, raid);
  raid.moveTo(second.player, "VAULT");
  ticks(all, 8);
  const prize = core.ItemIdentifiers.RONDACHE;
  Object.assign(vault.loot.get(second.player.getUsername()), { entries: [{ id: prize, amount: 1 }], pet: null });
  logout(second);
  assert.equal(banked(second, prize), 1, "banked as they left");
  login(t, second);
  ticks([first, second], 4);
  assert.equal(roomKey(second, raid), "VAULT");
  assert.equal(vault.loot.has(second.player.getUsername()), false, "no second roll");
});

test("a member still logged out when the raid ends is owed the loot, banked at their next login", (t) => {
  const { all, first, second, raid } = pair(t);
  const Vault = require(`${TFA}/Vault.FracturedArchive`);
  const saves = new Map();
  const persistence = core.GameConstants.PLAYER_PERSISTENCE;
  t.mock.method(persistence, "updateOffline", async (name, update) => {
    const save = saves.get(name) ?? { attributes: {} };
    update(save);
    saves.set(name, save);
    return true;
  });
  logout(second);
  toVault([first], first, raid);
  raid.leaveFinished(first.player);
  ticks([first], 6);
  assert.equal(raid.over, true);
  return new Promise((resolve) => setImmediate(resolve)).then(() => {
    assert.equal(saves.get(second.player.getUsername())?.attributes[Vault.OWED_ATTRIBUTE], true, "owed in their save");
    assert.equal(saves.has(first.player.getUsername()), false, "nothing owed to who was there");

    const old = second.player;
    const g = h.actor(t, { at: at(second), done: [] });
    g.player.setUsername(old.getUsername());
    g.player.setAttribute(Vault.OWED_ATTRIBUTE, true);
    h.PM.emitPlayerLogin({ player: g.player, username: g.player.getUsername() });
    assert.equal(g.player.getAttribute(Vault.OWED_ATTRIBUTE), null, "once only");
    assert.ok(g.messages.some(({ text }) => text === "Your unclaimed rewards from the Archive have been sent to your bank."), "their loot was banked");
    assert.ok(g.player.getBanks().some((bank) => bank?.getValidItems?.().length > 0), "and is there");
  });
});

test("a member who logged out mid-fight in a raid the others won gets the loot at login, and no wipe", (t) => {
  const { first, second, raid } = pair(t);
  const Vault = require(`${TFA}/Vault.FracturedArchive`);
  const saves = new Map();
  const persistence = core.GameConstants.PLAYER_PERSISTENCE;
  t.mock.method(persistence, "updateOffline", async (name, update) => {
    const save = saves.get(name) ?? { attributes: {} };
    update(save);
    saves.set(name, save);
    return true;
  });
  raid.rooms.get("GUARDIAN").start();
  for (const name of WORN) second.player.getInventory().add(new core.Item(core.ItemIdentifiers[name], 1), false);
  logout(second);
  const left = second.player.getAttribute(Raid.ATTR_LOGOUT);
  assert.equal(left?.fight, true, "their logout counts as a fall in the fight");
  // Their logout save, as the backend holds it.
  saves.set(second.player.getUsername(), { attributes: { [Raid.ATTR_LOGOUT]: left } });
  toVault([first], first, raid);
  raid.leaveFinished(first.player);
  ticks([first], 6);
  assert.equal(raid.over, true);
  return new Promise((resolve) => setImmediate(resolve)).then(() => {
    const saved = saves.get(second.player.getUsername()).attributes;
    assert.equal(saved[Vault.OWED_ATTRIBUTE], true, "owed in their save");
    // Logged in again with what the save holds.
    const old = second.player;
    const g = h.actor(t, { at: at(second), done: [] });
    g.player.setUsername(old.getUsername());
    g.player.setRegistered(true);
    for (const item of old.getInventory().getValidItems()) g.player.getInventory().add(item, false);
    for (const [key, value] of Object.entries(saved)) g.player.setAttribute(key, value);
    h.PM.emitPlayerLogin({ player: g.player, username: g.player.getUsername() });
    assert.equal(g.messages.some(({ text }) => /failed to survive/.test(text)), false, "no failure line");
    assert.equal(g.player.getInventory().getValidItems().length, WORN.length, "keeps every item");
    assert.ok(g.messages.some(({ text }) => text === "Your unclaimed rewards from the Archive have been sent to your bank."), "their loot was banked");
  });
});

// A logout in a fight counts as a fall, and a won fight brings its dead back: the raid ending before the vault
// (everyone left after Ocellus, or gave up after a won room) is no wipe, so their login takes nothing.
for (const [label, end] of [
  ["Ocellus falls and the others log out before the vault is built", async (t, all, raid, first, second) => {
    const room = finalStand(t, all, raid);
    for (const name of WORN) second.player.getInventory().add(new core.Item(core.ItemIdentifiers[name], 1), false);
    logout(second);
    room.fall();
    ticks([first], 4);
    logout(first);
  }],
  ["Bork falls and the others give up", async (t, all, raid, first, second) => {
    skipTo(all, raid, "BORK", 0);
    const room = raid.rooms.get("BORK");
    room.start();
    for (const name of WORN) second.player.getInventory().add(new core.Item(core.ItemIdentifiers[name], 1), false);
    logout(second);
    room.complete();
    raid.abandon(first.player);
    ticks([first], 6);
  }],
]) {
  test(`a member logged out mid-fight keeps their items when ${label}`, async (t) => {
    const { all, first, second, raid } = pair(t);
    const saves = new Map();
    const persistence = core.GameConstants.PLAYER_PERSISTENCE;
    // Their logout save, as the backend holds it, written as they leave.
    const logoutOf = second.player;
    const onLogout = logoutOf.onLogout.bind(logoutOf);
    logoutOf.onLogout = () => {
      onLogout();
      saves.set(logoutOf.getUsername(), { attributes: { [Raid.ATTR_LOGOUT]: logoutOf.getAttribute(Raid.ATTR_LOGOUT) } });
    };
    t.mock.method(persistence, "updateOffline", async (name, update) => {
      const save = saves.get(name);
      if (!save) return false;
      update(save);
      return true;
    });
    await end(t, all, raid, first, second);
    assert.equal(raid.over, true);
    assert.equal(raid.rooms.has("VAULT"), false, "no vault was built");
    await new Promise((resolve) => setImmediate(resolve));
    const saved = saves.get(second.player.getUsername()).attributes[Raid.ATTR_LOGOUT];
    assert.deepEqual(saved, { raid: raid.id, fight: false }, "the logout is kept, no longer as a fall");

    second.player.setAttribute(Raid.ATTR_LOGOUT, saved);
    login(t, second);
    assert.equal(second.messages.some(({ text }) => /failed to survive/.test(text)), false, "no failure line");
    assert.equal(second.player.getInventory().getValidItems().length, WORN.length, "keeps every item");
    assert.equal(Shared.inArchive(second.player.getLocation()), false, "and is out of the Archive");
  });
}
