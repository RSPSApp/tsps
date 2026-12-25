// Run after `yarn build`: node --test tests/duke-heavy-door.test.cjs
//
// After Desert Treasure II the heavy door in Ghorrock Dungeon leads into Duke Sucellus' asylum and lands beside its stairs,
// 3039,6417 (rsprox 3285 ticks 19761 to 19768, revision 234, a Grid Master world). Real object_option packets with every plugin loaded.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { planSetup, applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");

const HEAVY_DOOR = [49513, 2926, 10354], OUTSIDE = [2927, 10353, 0], BESIDE_THE_STAIRS = [3039, 6417, 0];
const OVERLAY = (161 << 16) | 1, BLACK = 174, FADE_SCRIPT = 948, MINIMAP_VARBIT = 6719;
let core, nextName = 1;
before(async () => { core = await boot(); });

function visitor(t, quests) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(...OUTSIDE));
  core.RegionManager.loadMapFiles(OUTSIDE[0], OUTSIDE[1]);
  player.setUsername(`heavydoor${nextName++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.ok(core.World.getPlayers().add(player));
  session.setPlayer(player);
  const connection = new ClientConnection(channel);
  connection.player = player;
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  for (let i = 0; i < 4 && player.isNeedsPlacement(); i++) core.World.process();
  player.needsPlacement = false;
  player.setRegistered(true);
  applySetup(player, planSetup({ skills: { hitpoints: 99 }, quests }, core), core);
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    if (core.World.getPlayers().get(player.getIndex()) === player) core.World.getPlayers().remove(player);
  });
  const sent = [], sender = player.getPacketSender();
  const on = (name, note) => { const real = sender[name].bind(sender); sender[name] = (...args) => { note(...args); return real(...args); }; };
  on("sendSubInterface", (at, group, type, options) => { if (at === OVERLAY && group === BLACK) sent.push(options.postScripts.some(({ scriptId, args: [, to] }) => scriptId === FADE_SCRIPT && to === 255) ? "to black" : "from black"); });
  on("closeSubInterface", (at) => { if (at === OVERLAY) sent.push("closed"); });
  on("sendVarbit", (id, value) => { if (id === MINIMAP_VARBIT) sent.push(value ? "minimap off" : "minimap on"); });
  return {
    player,
    /** What the player was sent over the screen since the last time. */
    news: () => sent.splice(0),
    /** Nothing over the screen, the minimap there, free to walk. */
    free: () => sender.getSubInterfaceAt(OVERLAY)?.groupId !== BLACK && !player.getMovementQueue().isMovementBlocked(),
    click: ([id, x, y]) => connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]),
    walk: ([x, y]) => connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0 }]),
    at: () => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()],
  };
}
const ticks = (count) => { for (let i = 0; i < count; i++) core.World.process(); };

const DONE = { "Desert Treasure II": "complete" };

test("after the quest the heavy door fades to black and lands beside the asylum's stairs in live's ticks, and the gate is a walk away", async (t) => {
  const p = visitor(t, DONE);
  await p.click(HEAVY_DOOR);
  const seen = [];
  for (let tick = 0; tick < 10; tick++) { ticks(1); seen.push([p.at()[1], ...p.news()].join(" ")); }
  assert.deepEqual(seen, [
    "10353 to black", // 19761, the click's own tick
    "10353 minimap off", "10353",
    "6417", // 19764
    "6417", "6417 minimap on from black", // 19766
    "6417", "6417 closed", // 19768
    "6417", "6417",
  ]);
  assert.deepEqual(p.at(), BESIDE_THE_STAIRS);
  assert.ok(p.free());
  await p.walk([3039, 6432]);
  ticks(20);
  assert.deepEqual(p.at(), [3039, 6432, 0]);
});

test("clicked on every tick it is one trip", async (t) => {
  const p = visitor(t, DONE);
  for (let tick = 0; tick < 10; tick++) { await p.click(HEAVY_DOOR); ticks(1); }
  assert.equal(p.news().filter((what) => what === "to black").length, 1);
  assert.deepEqual(p.at(), BESIDE_THE_STAIRS);
  assert.ok(p.free());
});

for (const [what, happens] of [
  ["taken elsewhere", (player) => player.moveTo(new core.Location(3222, 3218, 0))],
  ["killed", (player) => { player.setHitpoints(0); player.appendDeath(); }],
  ["with their tasks cancelled", (player) => { core.TaskManager.cancelTasks(player); core.TaskManager.cancelTasks(player.getIndex()); }],
]) {
  test(`a player ${what} on any tick of the trip is left with nothing over the screen`, async (t) => {
    for (let after = 0; after < 9; after++) {
      const p = visitor(t, DONE);
      await p.click(HEAVY_DOOR);
      ticks(after);
      happens(p.player);
      ticks(14);
      assert.ok(p.free(), `${after} ticks after the click`);
      assert.notEqual(p.news().filter((said) => said.startsWith("minimap")).pop(), "minimap off", `${after} ticks after the click`);
    }
  });
}

test("before the quest it doesn't", async (t) => {
  const p = visitor(t, {});
  await p.click(HEAVY_DOOR);
  ticks(6);
  assert.notEqual(p.at()[1], BESIDE_THE_STAIRS[1]);
  assert.ok(p.at()[1] > 10000, "still in Ghorrock Dungeon");
});
