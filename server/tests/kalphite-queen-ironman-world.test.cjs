// Run after `yarn build`: node --test tests/kalphite-queen-ironman-world.test.cjs
// What the rest of the game makes of the Ironmen's Kalphite Queen rooms: the Desert Diary, a Combat Achievement, ::teleports,
// the route planner and the dwarf multicannon. Every plugin loaded, real players and clicks, ticked by World.process().
require("./helpers/with-hub-plugins.cjs")("interface/TeleportInterface");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const world = require("./helpers/boss-world.cjs");
const { NpcSpawnDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcSpawnDefinitionLoader");
const Rooms = require("../plugins/bosses/kalphitequeen/Ironman.KalphiteQueen");

const TOP = [3508, 9497, 2], TUNNEL = [3509, 9497, 2], ENTRY = [3508, 9493, 0], TIED_ROPE = 10230;
let core, api, publicQueen;
before(async () => {
  ({ core, api } = await world.start([TOP]));
  if (core.NpcSpawnDefinition.all().length === 0) new NpcSpawnDefinitionLoader().load();
  publicQueen = core.NPC.create(core.NpcIdentifiers.KALPHITE_QUEEN_2, new core.Location(3474, 9496, 0));
  core.World.getAddNPCQueue().push(publicQueen);
  core.ObjectManager.register(new core.GameObject(TIED_ROPE, new core.Location(...TUNNEL), 10, 0, null), true);
});
after(() => world.stop());

function actor(t, mode, at = TOP) {
  const player = world.player(t, at);
  api.emitCustomEvent("ironman:set-mode", { player, mode });
  world.tick(1);
  return player;
}
const at = (player) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];

/** Both forms beaten with a flail: each is left on its last hitpoint first. */
async function killQueen(player) {
  world.wear(player, "VERACS_FLAIL");
  world.tick(2);
  const room = player.getPrivateArea();
  const [queen] = world.npcs((npc) => npc.getPrivateArea() === room && npc.getId() === core.NpcIdentifiers.KALPHITE_QUEEN_2);
  const flying = () => queen.getId() !== core.NpcIdentifiers.KALPHITE_QUEEN_2 && queen.getHitpoints() > 1;
  for (const beaten of [flying, () => !queen.isRegistered()]) {
    const { x, y } = { x: queen.getLocation().getX(), y: queen.getLocation().getY() };
    player.setLocation(new core.Location(x - 1, y, 0));
    queen.setHitpoints(1);
    world.fixDice(player, queen, [1]);
    const clickType = core.CacheDefinitions.getNpc(queen.getId()).actions.indexOf("Attack") + 1;
    await world.send(player, { type: "npc_option", index: queen.getIndex(), clickType });
    assert.ok(world.until(() => { player.setHitpoints(99); return beaten(); }, 40), player.messages.at(-1));
    world.tick(4);
  }
}

for (const [where, mode, enter] of [
  ["the public chamber", "none", (player) => player.moveTo(new core.Location(...ENTRY))],
  ["the Ironmen's shared room", "ironman", (player) => Rooms.enter(player, false)],
  ["an Ironman's private room", "hardcore", (player) => Rooms.enter(player, true)],
]) {
  test(`a kill in ${where} counts once for the Desert Diary, and for its Combat Achievement`, async (t) => {
    const player = actor(t, mode), tasks = [];
    api.onCustomEvent("diary:task", (event) => { if (event.player === player) tasks.push(event.task); });
    enter(player);
    await killQueen(player);
    assert.deepEqual(tasks, ["kill-the-kalphite-queen"]);
    assert.equal(player.messages.filter((line) => /completed a hard task in the Desert area/.test(line)).length, 1);
    assert.ok(player.completed.includes("Prayer Smasher"), player.completed.join());
  });
}

test("no other kill in an Ironman room, nor the Queen's in another private area, counts for the diary", (t) => {
  const player = actor(t, "ironman"), tasks = [];
  api.onCustomEvent("diary:task", (event) => { if (event.player === player) tasks.push(event.task); });
  Rooms.enter(player, true);
  const room = player.getPrivateArea();
  const dead = (id, area) => {
    const npc = core.NPC.create(id, new core.Location(3474, 9496, 0));
    npc.setArea(area);
    core.PluginManager.emitNpcDeath({ npc, killer: player });
  };
  dead(core.NpcIdentifiers.VULTURE, room);
  dead(core.NpcIdentifiers.KALPHITE_QUEEN_2, new core.PrivateArea([new core.Boundary(3456, 3519, 9472, 9535, 0)]));
  assert.deepEqual(tasks, []);
  dead(core.NpcIdentifiers.KALPHITE_QUEEN_2, room);
  assert.deepEqual(tasks, ["kill-the-kalphite-queen"]);
});

for (const [mode, lands] of [["none", [3508, 9494, 0]], ["ironman", TOP], ["ultimate", TOP]]) {
  test(`the Kalphite Queen row of ::teleports, ${mode === "none" ? "a normal player" : mode}`, async (t) => {
    const { GROUP_ID, ROW_UIDS, OP, Destinations } = require("../plugins/interface/TeleportInterface.entry")._test;
    const player = actor(t, mode, [3222, 3218, 0]);
    api.emitCustomEvent("teleports:open", { player, parts: ["teleports"] });
    world.tick(1);
    await world.click(player, GROUP_ID, ROW_UIDS[0] & 0xffff, Destinations.byKey("kalphite-queen").id, { op: OP.TELEPORT });
    assert.ok(world.until(() => at(player)[0] !== 3222, 20), player.messages.at(-1));
    world.tick(3);
    assert.deepEqual(at(player), lands);
    assert.equal(player.getPrivateArea() ?? null, null);
  });
}

for (const [mode, option] of [["none", "Climb-down"], ["ironman", "Climb-down (normal)"]]) {
  test(`walkTo takes ${mode === "none" ? "a normal player" : "an Ironman to the shared room"} down the tunnel`, async (t) => {
    const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
    const { PlayerActions } = require("../plugins/player-sdk/runtime/PlayerActions.PlayerSdk");
    const player = actor(t, mode, [3506, 9498, 2]), clicks = [];
    // The SDK reads what the client was sent, so the session is bound and started as a login does.
    player.getSession().setPlayer(player);
    player.client.sendPlayerBootstrap();
    world.tick(2);
    const sdk = new PlayerSDK({ core, username: player.getUsername(), owner: player });
    sdk.send = (packet) => {
      if (packet.type === "object_option") clicks.push(packet.action);
      player.client.inject([packet]);
      return { success: true, sent: packet };
    };
    const nextTick = PlayerSDK.nextTick;
    PlayerSDK.nextTick = async () => { await player.client.idle(); world.tick(1); };
    t.after(() => { PlayerSDK.nextTick = nextTick; });
    const result = await new PlayerActions(sdk).walkTo(3508, 9493, 1, { z: 0 });
    assert.deepEqual([clicks, at(player)[2]], [[option], 0], JSON.stringify(result));
    assert.equal(Rooms.sharedCount(), mode === "none" ? 0 : 1);
    assert.equal(player.getPrivateArea()?.isShared, mode === "none" ? undefined : true);
  });
}
const Cannon = require("../plugins/items/dwarfcannon/Common.DwarfCannon");
const Restrictions = require("../plugins/items/dwarfcannon/Restrictions.DwarfCannon");
const Nulodion = require("../plugins/items/dwarfcannon/Nulodion.DwarfCannon");
const BALLS = 200;

/** A cannon set up by its owner's click beside the Queen's spawn, loaded, with every part out of the inventory. */
async function cannonBy(player, tile = [3479, 9496, 0]) {
  const { ItemIdentifiers: I } = core;
  for (const part of Cannon.KINDS.plain.parts) player.getInventory().adds(part, 1);
  player.getInventory().adds(I.STEEL_CANNONBALL, BALLS);
  player.setLocation(new core.Location(...tile));
  await world.clickItem(player, I.CANNON_BASE, "Set-up");
  healed(player, 16);
  return Cannon.cannonOf(player);
}
const standing = (cannon) => core.ObjectManager.objectsAt(cannon.sw).some((object) => object.getPrivateArea() === cannon.area);
const healed = (player, ticks) => world.tick(ticks, () => { player.setHitpoints(99); });
const parts = (player) => Cannon.KINDS.plain.parts.map((part) => player.getInventory().getAmount(part));
async function clickCannon(player, cannon, option) {
  const clickType = core.CacheDefinitions.getObject(cannon.object.getId()).actions.indexOf(option) + 1;
  await world.send(player, { type: "object_option", id: cannon.object.getId(), x: cannon.sw.getX(), y: cannon.sw.getY(), clickType });
  healed(player, 8);
}
/** What Nulodion hands back for "I've lost my cannon.", asked twice. */
function reclaimed(player) {
  const event = { player, npcId: core.NpcIdentifiers.NULODION, kind: "message", text: Nulodion.GIVES_CANNON };
  Nulodion.giveCannon(event);
  Nulodion.giveCannon(event);
  return parts(player);
}

/** The damage `player`'s cannon deals from now on, by NPC. Each is in `room` as it is hit (a slain one leaves it later). */
function shots(player, room = player.getPrivateArea()) {
  const dealt = new Map();
  api.onPlayerDealtDamage(({ player: by, target, hit }) => {
    if (by !== player) return;
    dealt.set(target, (dealt.get(target) ?? 0) + hit.getTotalDamage());
    if (target.getPrivateArea() !== room) dealt.strayed = true;
  });
  return dealt;
}
const queenOf = (room) => world.npcs((npc) => npc.getPrivateArea() === room && npc.getDefinition().getName() === "Kalphite Queen")[0];

for (const isPrivate of [false, true]) {
  test(`a cannon in ${isPrivate ? "a private room" : "the shared room"}: set up, fired and picked up by click; it hits the Queen in both forms and her kalphites`, async (t) => {
    const player = actor(t, "ironman");
    Rooms.enter(player, isPrivate);
    const room = player.getPrivateArea();
    const cannon = await cannonBy(player);
    assert.equal(cannon?.stage, 4, player.messages.at(-1));
    assert.equal(cannon.steel, 30);
    assert.ok(cannon.object.getPrivateArea() === room);
    const worker = api.spawnNpc({ id: core.NpcIdentifiers.KALPHITE_WORKER, x: 3483, y: 9496, z: 0 });
    room.add(worker);
    const dealt = shots(player), queen = queenOf(room);
    const landed = (test) => [...dealt].some(([npc, damage]) => damage > 0 && test(npc));
    // `target` is held east of the cannon: some tiles further off lie in none of its firing zones (docs/dwarf-cannon.md).
    const shootUntil = (target, done) => world.until(() => {
      target.setLocation(new core.Location(3483, 9496, 0));
      player.setHitpoints(99);
      cannon.steel = 30;
      return done();
    }, 1500);
    await clickCannon(player, cannon, "Fire");
    assert.equal(cannon.firing, true);
    const guardian = world.npcs((npc) => npc.getPrivateArea() === room && npc.getDefinition().getName() === "Kalphite Guardian")[0];
    for (const target of [worker, guardian, queen]) {
      assert.ok(shootUntil(target, () => landed((npc) => npc === target)), target.getDefinition().getName());
    }
    assert.equal(queen.getId(), core.NpcIdentifiers.KALPHITE_QUEEN_2);
    queen.setHitpoints(1);
    assert.ok(shootUntil(queen, () => queen.getId() !== core.NpcIdentifiers.KALPHITE_QUEEN_2 && queen.getHitpoints() > 1), "the cannon beats the first form");
    dealt.clear();
    assert.ok(shootUntil(queen, () => landed((npc) => npc === queen)), "the flying Queen");
    assert.equal(dealt.strayed, undefined);
    cannon.firing = false;
    const held = player.getInventory().getAmount(core.ItemIdentifiers.STEEL_CANNONBALL), loaded = cannon.steel;
    await clickCannon(player, cannon, "Pick-up");
    assert.deepEqual(parts(player), [1, 1, 1, 1]);
    assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.STEEL_CANNONBALL), held + loaded);
    assert.ok(Cannon.cannonOf(player) === null);
    assert.equal(standing(cannon), false);
    player.moveTo(new core.Location(...TOP));
    world.tick(2);
    assert.deepEqual(reclaimed(player), [1, 1, 1, 1], "picked up, there is nothing to get back");
  });
}

test("two private rooms: each has its own cannon on the same tiles, seen, heard, fired and picked up only there", async (t) => {
  const one = actor(t, "ironman"), two = actor(t, "ironman"), outside = actor(t, "none", ENTRY);
  Rooms.enter(one, true);
  Rooms.enter(two, true);
  const seen = [];
  for (const other of [two, outside]) {
    const sender = other.getPacketSender();
    for (const name of ["sendObject", "sendObjectAnimation"]) {
      const send = sender[name].bind(sender);
      sender[name] = (object, ...rest) => { if (/annon/.test(object.getDefinition()?.name ?? "")) seen.push(name); return send(object, ...rest); };
    }
    const sound = sender.sendAreaSound.bind(sender);
    sender.sendAreaSound = (id, ...rest) => { if ([1667, 2876, 2877].includes(id)) seen.push("sendAreaSound"); return sound(id, ...rest); };
  }
  two.setLocation(new core.Location(3479, 9492, 0));
  outside.setLocation(new core.Location(3479, 9492, 0));
  const first = await cannonBy(one), dealt = shots(one);
  await clickCannon(one, first, "Fire");
  world.tick(80, () => { for (const each of [one, two, outside]) each.setHitpoints(99); });
  assert.ok(dealt.size > 0, "it fired");
  assert.equal(dealt.strayed, undefined);
  assert.deepEqual(seen, []);
  await clickCannon(two, first, "Pick-up");
  assert.ok(!two.messages.includes("This isn't your cannon."), "nothing stands there in the other room");
  assert.ok(Cannon.cannonOf(one) === first);
  const second = await cannonBy(two);
  assert.equal(second?.stage, 4, two.messages.at(-1));
  assert.ok(second.sw.equals(first.sw));
  await clickCannon(two, second, "Pick-up");
  assert.deepEqual(parts(two), [1, 1, 1, 1]);
  assert.ok(Cannon.cannonOf(one) === first);
  assert.ok(core.ObjectManager.objectsAt(first.sw).includes(first.object));
});

/** The player back in the world with what a save keeps of the cannon. */
function loggedInAgain(t, player) {
  const back = actor(t, "ironman");
  for (const key of [Cannon.STATE_ATTRIBUTE, Cannon.LOST_ATTRIBUTE]) back.setAttribute(key, structuredClone(player.getAttribute(key) ?? null));
  const username = player.getUsername();
  back.getUsername = () => username;
  api.core.PluginManager.emitPlayerLogin({ player: back, username, isNewAccount: false });
  return back;
}
for (const [how, leave] of [
  ["leaving", (player) => player.moveTo(new core.Location(...TOP))],
  ["a teleport", (player) => player.moveTo(new core.Location(3222, 3218, 0))],
  ["a death", (player) => { player.setHitpoints(0); player.appendDeath(); }],
  ["a logout", (player, t) => { player.onLogout(); return loggedInAgain(t, player); }],
  ["a server stop", (player, t) => {
    const cannon = Cannon.cannonOf(player);
    const back = () => loggedInAgain(t, player);
    Cannon.forget(cannon); // the stopped server's cannons are gone; only the save is left
    return back();
  }],
]) {
  test(`${how} with a cannon standing in a private room: Nulodion has it, once, with its balls`, async (t) => {
    const player = actor(t, "ironman");
    Rooms.enter(player, true);
    const cannon = await cannonBy(player);
    assert.equal(cannon?.stage, 4, player.messages.at(-1));
    const owner = leave(player, t) ?? player;
    world.tick(20);
    assert.ok((owner.getPrivateArea() ?? null) === null);
    assert.equal(cannon.gone, true);
    assert.ok(Cannon.cannonOf(owner) === null);
    assert.equal(standing(cannon), false);
    assert.deepEqual(parts(owner), [0, 0, 0, 0]);
    assert.ok(owner.messages.includes("<col=ef1020>Your cannon has decayed. Speak to Nulodion to get a new one!"));
    assert.deepEqual(reclaimed(owner), [1, 1, 1, 1]);
    assert.equal(owner.getAttribute(Cannon.STATE_ATTRIBUTE) ?? null, null);
    assert.deepEqual(owner.getAttribute(Cannon.RECOVERED_AMMO_ATTRIBUTE), { steel: 30, granite: 0 });
  });
}

test("a cannon in the shared room stands, idle, while its owner is away, is no other Ironman's, and goes when the room closes", async (t) => {
  const owner = actor(t, "ironman"), other = actor(t, "ironman");
  Rooms.enter(owner, false);
  Rooms.enter(other, false);
  const cannon = await cannonBy(owner);
  await clickCannon(owner, cannon, "Fire");
  other.setLocation(new core.Location(3479, 9492, 0));
  await clickCannon(other, cannon, "Pick-up");
  assert.equal(other.messages.at(-1), "This isn't your cannon.");
  owner.moveTo(new core.Location(...TOP));
  world.tick(2);
  const loaded = cannon.steel, dealt = shots(owner);
  world.tick(40, () => { owner.setHitpoints(99); other.setHitpoints(99); });
  assert.deepEqual([cannon.steel, dealt.size, cannon.gone], [loaded, 0, false]);
  other.moveTo(new core.Location(...TOP));
  world.tick(Rooms.SHARED_LINGER + 5);
  assert.equal(cannon.gone, true);
  assert.deepEqual(reclaimed(owner), [1, 1, 1, 1]);
});

test("any other private area still refuses a cannon, on the chamber's own tiles too", async (t) => {
  const player = actor(t, "ironman", ENTRY);
  const area = new core.PrivateArea([new core.Boundary(3456, 3519, 9472, 9535, 0)]);
  area.enter(player);
  assert.ok((await cannonBy(player)) === null);
  assert.equal(player.messages.at(-1), Restrictions.load().default);
  assert.deepEqual(parts(player), [1, 1, 1, 1]);
});
