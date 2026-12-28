// Run after `yarn build`: node --test tests/kalphite-queen-ironman-world.test.cjs
// What the rest of the game makes of the Ironmen's Kalphite Queen rooms: the Desert Diary, a Combat Achievement, ::teleports
// and the route planner. Every plugin loaded, real players and clicks, ticked by World.process().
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
    const { GROUP_ID, ROW_UIDS, OP, Destinations } = require("../plugins/interface/TeleportInterface.plugin")._test;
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