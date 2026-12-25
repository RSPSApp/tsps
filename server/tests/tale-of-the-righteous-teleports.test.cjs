// Run after `yarn build`: node --test tests/tale-of-the-righteous-teleports.test.cjs
//
// Archeio's teleport to the archive, Istoria's back to the library and Pagida's to the prison, as public rsprox.com
// recordings on normal worlds show them (44d8e050b28d435994838b4c3f8d6dbf ticks 588-595 and 668-675, Istoria's
// 9405d6837b8244138374f753124a1f84 ticks 4893-4901; docs/quests/tale-of-the-righteous/README.md has the others). Real packets, every plugin, the real transcripts; what the player's client is sent.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const CAST_TICKS = 3, CAST_ANIMATION = 3865, CAST_GRAPHIC = 1296, RESET = 65535;
const TELEPORT_SOUND = 200, CAST_SOUND = 199, SOUND_RANGE = 10;
const BUSY_VARBIT = 12393;
const ARCHEIO = [1624, 3808, 0], PAGIDA = [1554, 10221, 0];
const ARCHIVE = [1552, 10221, 0], PRISON = [1588, 10199, 0];
const ISTORIA = [1554, 10222, 0], LIBRARY = [1625, 3807, 0];
const ISTORIA_MAP_ID = 11151; // the id she stands on the map with; she shows as 11112 or 11113
const LEAVE_OFFER = "I can teleport you back to the Grand Library. Would you like to leave now?";
const PRISON_TALK = ["I have a question about King Shayzien VII.", "Yes please."];
const PREPARE = "Very well, prepare yourself.";
const ARCHEIO_TELEPORT_CLICK = 3, ISTORIA_TELEPORT_CLICK = 3;

before(async () => {
  h.key = "tale_of_the_righteous";
  await h.setup([[1624, 3808], [1554, 10221], [1588, 10199]], { definitions: true });
});
after(h.teardown);

function meet(t, npcId, [x, y, z], stage, done = ["client_of_kourend"]) {
  const f = h.actor(t, { stage, at: [x, y - 1, z], done });
  f.sent = [];
  const sender = f.player.getPacketSender();
  for (const name of ["sendSound", "sendAreaSound", "sendVarbit"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { f.sent.push({ tick: f.tick, name, args }); return original(...args); };
  }
  const graphic = f.player.performGraphic.bind(f.player);
  f.graphics = [];
  f.player.performGraphic = (value) => {
    if (value) f.graphics.push({ tick: f.tick, id: value.getId(), height: Number(value.getHeight?.() ?? 0) });
    return graphic(value);
  };
  return { f, npc: h.spawn(f, h.core.NpcIdentifiers[npcId] ?? npcId, [x, y, z]) };
}
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const casts = (f) => f.animations.filter(({ id }) => id === CAST_ANIMATION).map(({ tick }) => tick);

/** Goes on with a talk until the line `until` is on screen. */
async function follow(f, npc, picks, until) {
  const queue = [...picks];
  await h.talk(f, npc);
  for (let i = 0; i < 60; i++) {
    const line = h.shown(f);
    assert.ok(line, `the talk ended before "${until}"`);
    if (line.text === until) return;
    if (line.who === "menu") await h.choose(f, queue.shift());
    else await h.continueLine(f);
  }
  assert.fail(until);
}

/** The whole cast from `tick` on, as the recordings have it. */
function assertCast(f, tick, from, to) {
  assert.deepEqual(casts(f), [tick]);
  assert.deepEqual(f.graphics.filter(({ id }) => id === CAST_GRAPHIC), [{ tick, id: CAST_GRAPHIC, height: 0 }]);
  const sounds = f.sent.filter(({ name }) => name === "sendSound");
  assert.deepEqual(sounds.map((s) => [s.tick, s.args[0]]), [[tick, CAST_SOUND]]);
  const area = f.sent.filter(({ name }) => name === "sendAreaSound");
  assert.equal(area.length, 1, JSON.stringify(area));
  assert.deepEqual([area[0].tick, area[0].args[0], area[0].args[1], area[0].args[2]], [tick, TELEPORT_SOUND, from[0], from[1]]);
  assert.ok(area[0].args.includes(SOUND_RANGE));
  assert.equal(h.shown(f), null, "the chat closes on the cast");
  assert.deepEqual(at(f), from);
  h.ticks(f, CAST_TICKS - 1);
  assert.deepEqual(at(f), from, "still there on the second tick");
  h.tick(f);
  assert.deepEqual(at(f), to);
  const busy = f.sent.filter(({ name, args }) => name === "sendVarbit" && args[0] === BUSY_VARBIT);
  assert.deepEqual([busy.at(-1).tick, busy.at(-1).args[1]], [tick + CAST_TICKS, 0]);
  h.tick(f);
  assert.deepEqual(f.animations.filter((a) => a.tick > tick).map((a) => [a.tick, a.id]), [[tick + CAST_TICKS, RESET], [tick + CAST_TICKS + 1, RESET]]);
}
/** A player who has just logged in is busy for some ticks, and a click is dropped. */
const settle = (f) => { for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f); assert.equal(f.player.busy(), false); };
const step = (f, x, y) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0 }]);

test("Archeio casts as \"Yes please!\" is continued", async (t) => {
  const { f, npc } = meet(t, "ARCHEIO", ARCHEIO, 1);
  await follow(f, npc, ["Yes please!"], "Yes please!");
  assert.deepEqual(casts(f), []);
  const from = at(f);
  await h.continueLine(f);
  assertCast(f, f.tick, from, ARCHIVE);
});

test("Archeio's Teleport option is the same cast", async (t) => {
  const { f, npc } = meet(t, "ARCHEIO", ARCHEIO, 1);
  settle(f);
  const from = at(f);
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: ARCHEIO_TELEPORT_CLICK }]);
  for (let i = 0; i < 6 && !casts(f).length; i++) h.tick(f);
  assertCast(f, f.tick, from, ARCHIVE);
});

test("Istoria's Teleport option casts the player back to the library, before the quest and during it", async (t) => {
  for (const [id, stage] of [["ISTORIA", 0], ["ISTORIA", 4], ["ISTORIA_2", 0], [ISTORIA_MAP_ID, 0]]) {
    const { f, npc } = meet(t, id, ISTORIA, stage);
    settle(f);
    const from = at(f);
    await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: ISTORIA_TELEPORT_CLICK }]);
    for (let i = 0; i < 6 && !casts(f).length; i++) h.tick(f);
    assertCast(f, f.tick, from, LIBRARY);
  }
});

test("Istoria casts as her offer to leave is accepted, and not as it is refused", async (t) => {
  for (const stage of [0, 4]) {
    const { f, npc } = meet(t, "ISTORIA", ISTORIA, stage);
    await follow(f, npc, ["How do I get out of here?"], LEAVE_OFFER);
    await h.continueLine(f);
    const from = at(f);
    await h.choose(f, "Yes please.");
    assertCast(f, f.tick, from, LIBRARY);
  }
  const { f, npc } = meet(t, "ISTORIA", ISTORIA, 0);
  await follow(f, npc, ["How do I get out of here?"], LEAVE_OFFER);
  await h.continueLine(f);
  await h.choose(f, "No thanks.");
  while (h.shown(f)) await h.continueLine(f);
  h.ticks(f, CAST_TICKS + 1);
  assert.deepEqual([casts(f).length, at(f)], [0, [ISTORIA[0], ISTORIA[1] - 1, 0]]);
});

test("walking away from Istoria's offer casts nothing", async (t) => {
  const { f, npc } = meet(t, "ISTORIA", ISTORIA, 0);
  await follow(f, npc, ["How do I get out of here?"], LEAVE_OFFER);
  await step(f, ISTORIA[0], ISTORIA[1] - 3);
  h.ticks(f, CAST_TICKS + 1);
  assert.equal(casts(f).length, 0);
});

test("Pagida casts as her last line is continued, and the player lands at the east end of the prison", async (t) => {
  const { f, npc } = meet(t, "PAGIDA", PAGIDA, 1);
  await follow(f, npc, PRISON_TALK, PREPARE);
  assert.deepEqual([casts(f).length, at(f)], [0, [PAGIDA[0], PAGIDA[1] - 1, 0]]);
  const from = at(f);
  await h.continueLine(f);
  assertCast(f, f.tick, from, PRISON);
});

test("leaving at Pagida's last line casts nothing", async (t) => {
  for (const [how, leave] of [
    ["walking off", async (f) => { await step(f, PAGIDA[0], PAGIDA[1] - 3); h.ticks(f, 3); }],
    ["a teleport", (f) => {
      h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false);
      h.ticks(f, 6);
    }],
    ["a death", (f) => { f.player.appendDeath(); h.ticks(f, 8); }],
  ]) {
    const { f, npc } = meet(t, "PAGIDA", PAGIDA, 1);
    await follow(f, npc, PRISON_TALK, PREPARE);
    await leave(f);
    await h.continueLine(f);
    h.ticks(f, CAST_TICKS + 1);
    assert.equal(casts(f).length, 0, how);
    assert.notDeepEqual(at(f), PRISON, how);
  }
});

test("nothing during the cast stops it or starts a second one, and the player is free after it", async (t) => {
  const { f, npc } = meet(t, "ARCHEIO", ARCHEIO, 1);
  settle(f);
  const click = { type: "npc_option", index: npc.getIndex(), clickType: ARCHEIO_TELEPORT_CLICK };
  await f.connection.dispatch([click, click]);
  for (let i = 0; i < 6 && !casts(f).length; i++) h.tick(f);
  await step(f, ARCHEIO[0], ARCHEIO[1] - 4);
  await f.connection.dispatch([click]);
  h.ticks(f, CAST_TICKS);
  assert.deepEqual([casts(f).length, at(f)], [1, ARCHIVE]);
  h.ticks(f, CAST_TICKS + 2);
  assert.deepEqual([casts(f).length, at(f)], [1, ARCHIVE]);
  await step(f, ARCHIVE[0], ARCHIVE[1] - 2);
  h.ticks(f, 4);
  assert.notDeepEqual(at(f), ARCHIVE, "free to walk");
});

test("a death, a logout or cancelled tasks during the cast keep the player out of the prison", async (t) => {
  for (const [how, end] of [
    ["death", (f) => f.player.appendDeath()],
    ["logout", (f) => h.core.World.getPlayers().remove(f.player)],
    ["cancelled tasks", (f) => h.core.TaskManager.cancelTasks(f.player)],
  ]) {
    const { f, npc } = meet(t, "PAGIDA", PAGIDA, 1);
    await follow(f, npc, PRISON_TALK, PREPARE);
    await h.continueLine(f);
    assert.equal(casts(f).length, 1, how);
    end(f);
    h.ticks(f, CAST_TICKS + 1);
    assert.notDeepEqual(at(f), PRISON, how);
    if (how === "logout") assert.deepEqual([f.player.isRegistered(), at(f)], [false, [PAGIDA[0], PAGIDA[1] - 1, 0]], "gone from the world, and not moved");
    if (how === "cancelled tasks") assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "nobody stays held");
  }
});
