// Run after `yarn build`: node --test tests/ribbiting-tale-plushy.test.cjs
//
// Marcellus's chest and the dung in The Ribbiting Tale of a Lily Pad Labour Dispute, against four public rsprox.com
// recordings on normal worlds: 00f9e47ab3884a55b2c1fd82c66653b4, 5c233a3a07df4e2fa5e7d38ec2bddf4c,
// ebad4536d9a847b387ba6cc5a537950c and 1cd8a386473d4f2b84efdddabdd26aea. Real packets, every plugin, the real cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const CHEST = { id: 50895, x: 1676, y: 2974 }, DUNG = { id: 52979, x: 1694, y: 2976 };
const BY_CHEST = [1677, 2974, 0], NEAR_CHEST = [1678, 2976, 0]; // 00f9e47a tick 1132
const BY_DUNG = [1695, 2976, 0], NEAR_DUNG = [1696, 2976, 0]; // 00f9e47a tick 1239
const AWAY = [1689, 2979];
const STAGE_STEAL = 22, STAGE_CHEST = 24, STAGE_PLANTED = 26;
const LOCK = 809, CODE = 334490; // combination_lock and NALIA's letters
const BUSY_VARBIT = 12393, MINIMAP_VARBIT = 6719;
const OPEN_CHEST = 536, STOOP = 827;
const UNLOCK = 2419, CHEST_OPENS = 52, CHEST_CLOSES = 51, SPLAT = 2285;
const CUTHBERT = 12957;
const SHOUT = "You! Prepare to face the Lord of Dread!";
const FOUND = "You unlock the chest and find a plushy inside.", PLACED = "You place the plushy right in the middle of the dung.";
const LEVEL = 61;
let core;

before(async () => {
  h.key = "the_ribbiting_tale_of_a_lily_pad_labour_dispute";
  await h.setup([[1692, 2983], [1676, 2974]], { definitions: true });
  core = h.core;
  // The server's order (Player.process): the player steps, then looks for an arrival. The harness looks first.
  h.tick = (f) => {
    f.tick++;
    core.World.processCycle++;
    core.TaskManager.process();
    f.connection.processTurnPackets();
    const before = at(f).join();
    f.player.getMovementQueue().process();
    if (at(f).join() !== before) f.stepped = f.tick;
    core.TaskManager.processWalkTo(f.player.getIndex());
    AreaManager.process(f.player);
    f.player.getSession().flushClient(core.World.processCycle);
    f.player.resetUpdating();
  };
});
after(h.teardown);

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const click = (f, { id, x, y }) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const walk = (f) => f.connection.dispatch([{ type: "move", worldX: AWAY[0], worldY: AWAY[1], modifierFlags: 0 }]);
const plushies = (f) => f.player.getInventory().getAmount(core.ItemIdentifiers.PLUSHY);
const until = (f, tick) => { while (f.tick < tick) h.tick(f); };
const started = (f, animation) => f.animations.filter(({ id }) => id === animation).map(({ tick }) => tick);
const lockUp = (f) => f.player.getInterfaceId() === LOCK;
const cuthberts = (f) => [...core.World.getNpcs()].filter((npc) => npc?.getId?.() === CUTHBERT && npc.getOwner?.() === f.player);

function actor(t, stage, tile, items = []) {
  const f = h.actor(t, { stage, at: tile, done: ["children_of_the_sun"], items: items.map((name) => core.ItemIdentifiers[name]) });
  f.player.getSkillManager().setMaxLevels(core.Skill.MAGIC, LEVEL);
  f.player.getSkillManager().setCurrentLevel(core.Skill.MAGIC, LEVEL, false);
  const sender = f.player.getPacketSender(), send = sender.sendVarbit;
  f.busy = []; // the harness notes outermost calls only, and `busy` goes off inside the removal that closes the box
  sender.sendVarbit = function (id, value, ...rest) { if (id === BUSY_VARBIT) f.busy.push([f.tick, value]); return send.call(this, id, value, ...rest); };
  h.ticks(f, 3);
  return f;
}
/** Clicks until the lock is up; the tick it opened. */
async function openLock(f) {
  await click(f, CHEST);
  for (let i = 0; i < 12 && !lockUp(f); i++) h.tick(f);
  assert.equal(lockUp(f), true);
  return f.tick;
}
/** Enters the code; the tick the chest unlocks. */
async function unlock(f) {
  await openLock(f);
  h.ticks(f, 2);
  await f.connection.dispatch([{ type: "dialogue_amount", amount: CODE }]);
  for (let i = 0; i < 3 && !started(f, OPEN_CHEST).length; i++) h.tick(f);
  assert.equal(started(f, OPEN_CHEST).length, 1);
  return started(f, OPEN_CHEST)[0];
}
/** Clicks until the player stoops over the dung; its tick. */
async function plant(f) {
  await click(f, DUNG);
  for (let i = 0; i < 12 && !started(f, STOOP).length; i++) h.tick(f);
  assert.equal(started(f, STOOP).length, 1);
  return started(f, STOOP)[0];
}
const SOUNDS = [UNLOCK, CHEST_OPENS, CHEST_CLOSES, SPLAT];
const sounds = (f, from) => f.calls.filter(({ name, args }) => name === "sendSoundEffect" && SOUNDS.includes(args[0])).map(({ args, tick }) => [tick - from, args[0], args[2]]);
const varbits = (f, from, id) => id === BUSY_VARBIT ? f.busy.filter(([tick]) => tick >= from).map(([tick, on]) => [tick - from, on]) : f.calls.filter(({ name, args, tick }) => name === "sendVarbit" && args[0] === id && tick >= from).map(({ args, tick }) => [tick - from, args[1]]);

const useItem = (name, option) => (f) => {
  const itemId = core.ItemIdentifiers[name];
  return f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: f.player.getInventory().getSlotForItemId(itemId), itemId, option }]);
};
const ESCAPES = [
  { items: ["LAW_RUNE", "AIR_RUNE", "AIR_RUNE", "AIR_RUNE", "FIRE_RUNE"], use: (f) => {
    const { widgetId } = core.CacheDefinitions.getSpellByName("Varrock Teleport");
    return f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1 }]);
  } },
  { items: ["VARROCK_TELEPORT"], use: useItem("VARROCK_TELEPORT", "Break") },
  { items: ["ECTOPHIAL"], use: useItem("ECTOPHIAL", "Empty") },
];
const LEAVE = {
  "a teleport the player does not cast": (f) => core.TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), core.TeleportType.NORMAL, false),
  "being moved": (f) => f.player.moveTo(new core.Location(...AWAY, 0)),
  "a death": (f) => f.player.setHitpoints(0),
};

// 00f9e47a ticks 1132-1134, 5c233a3a 1130-1132, ebad4536 5331-5333, 1cd8a386 8252-8254.
test("the lock comes up two ticks after a walk's last step", async (t) => {
  const f = actor(t, STAGE_STEAL, NEAR_CHEST);
  const opened = await openLock(f);
  assert.deepEqual(at(f), BY_CHEST.slice(0, 2));
  assert.equal(opened - f.stepped, 2);
  // `busy` comes with the lock (00f9e47a tick 1134).
  assert.deepEqual(varbits(f, 0, BUSY_VARBIT).filter(([, on]) => on), [[opened, 1]]);
});

// Ours: no public recording closes the lock or tries a wrong code.
test("busy goes off with the lock when it closes unopened", async (t) => {
  const CLOSES = {
    "a wrong code": (f) => f.connection.dispatch([{ type: "dialogue_amount", amount: CODE - 1 }]),
    "a walk": walk,
    "a removal by other content": (f) => f.player.getPacketSender().sendInterfaceRemoval(),
  };
  for (const [how, close] of Object.entries(CLOSES)) {
    const f = actor(t, STAGE_STEAL, BY_CHEST);
    const opened = await openLock(f);
    h.ticks(f, 3);
    assert.equal(f.player.getPacketSender().getVarbit(BUSY_VARBIT), 1, how);
    await close(f);
    for (let i = 0; i < 3 && lockUp(f); i++) h.tick(f);
    assert.equal(lockUp(f), false, how);
    assert.deepEqual(varbits(f, opened, BUSY_VARBIT), [[0, 1], [f.tick - opened, 0]], how);
    assert.equal(h.stage(f), STAGE_STEAL);
  }
  const full = actor(t, STAGE_STEAL, BY_CHEST, Array(28).fill("BRONZE_AXE"));
  await openLock(full);
  await full.connection.dispatch([{ type: "dialogue_amount", amount: CODE }]);
  h.ticks(full, 2);
  assert.equal(full.player.getPacketSender().getVarbit(BUSY_VARBIT), 0, "no room");
  assert.equal(h.stage(full), STAGE_STEAL);
});

// Ours: no public recording shows either click from beside the loc.
test("a player already beside the chest or the dung acts on the click", async (t) => {
  const f = actor(t, STAGE_STEAL, BY_CHEST);
  const clicked = f.tick;
  assert.equal(await openLock(f), clicked + 1);
  const g = actor(t, STAGE_CHEST, BY_DUNG, ["PLUSHY"]);
  const from = g.tick;
  assert.equal(await plant(g), from + 1);
});

// 00f9e47a ticks 1178-1179, 5c233a3a 1155-1156, ebad4536 5376-5377, 1cd8a386 8322-8323.
test("the code unlocks the chest with the unlock sound twice, and the plushy's box a tick later", async (t) => {
  const f = actor(t, STAGE_STEAL, BY_CHEST);
  const from = await unlock(f);
  assert.deepEqual([h.stage(f), plushies(f), h.shown(f)], [STAGE_CHEST, 0, null]);
  h.tick(f);
  assert.equal(plushies(f), 1);
  assert.equal(h.shown(f).text, FOUND);
  h.ticks(f, 4);
  assert.deepEqual(sounds(f, from), [[0, UNLOCK, 0], [0, UNLOCK, 0], [0, CHEST_OPENS, 10], [1, CHEST_CLOSES, 45]]);
  assert.equal(h.shown(f).text, FOUND, "the box waits for the player");
  // `busy` stays on from the lock to the found box's end, 1134 to 1184 in 00f9e47a, where a walk closes it.
  const [[locked]] = varbits(f, 0, BUSY_VARBIT).filter(([, on]) => on);
  assert.ok(locked < from);
  await walk(f);
  h.tick(f);
  assert.equal(h.shown(f), null);
  assert.deepEqual(varbits(f, locked, BUSY_VARBIT), [[0, 1], [f.tick - locked, 0]]);
});

// 00f9e47a ticks 1239-1245, 5c233a3a 1180-1187, ebad4536 5399-5405, 1cd8a386 8390-8393.
test("the plushy goes in three ticks after a walk's last step, and Cuthbert comes with one shout", async (t) => {
  const f = actor(t, STAGE_CHEST, NEAR_DUNG, ["PLUSHY"]);
  const from = await plant(f);
  assert.deepEqual(at(f), BY_DUNG.slice(0, 2));
  assert.equal(from - f.stepped, 2);
  assert.deepEqual([h.stage(f), plushies(f)], [STAGE_CHEST, 1]);
  h.tick(f);
  assert.deepEqual([h.stage(f), plushies(f), h.shown(f).text], [STAGE_PLANTED, 0, PLACED]);
  assert.deepEqual(sounds(f, from), [[1, SPLAT, 0]]);
  assert.deepEqual([varbits(f, from, BUSY_VARBIT), varbits(f, from, MINIMAP_VARBIT)], [[[0, 1]], []]);
  h.ticks(f, 3);
  assert.equal(cuthberts(f).length, 0, "he waits for the box");
  await h.continueLine(f);
  assert.deepEqual(varbits(f, from, BUSY_VARBIT), [[0, 1], [f.tick - from, 0]], "off as the box is continued (1241 and 1245)");
  h.ticks(f, 2);
  assert.equal(cuthberts(f).length, 1);
  const shouts = f.messages.filter(({ text }) => text.includes(SHOUT));
  assert.deepEqual(shouts.map(({ text, type }) => [text, type]), [[`Cuthbert, Lord of Dread|${SHOUT}`, core.ChatType.NPC_SAY]]);
  assert.equal(h.shown(f), null);
});

test("clicks do nothing as the player stoops, and two in one tick plant it once", async (t) => {
  const f = actor(t, STAGE_CHEST, BY_DUNG, ["PLUSHY"]);
  await click(f, DUNG);
  const from = await plant(f);
  await walk(f);
  h.ticks(f, 3);
  assert.equal(h.stage(f), STAGE_PLANTED);
  assert.equal(started(f, STOOP).length, 1);
  assert.equal(sounds(f, from).length, 1);
});

test("two clicks on the chest in one tick bring up one lock, and one code gives one plushy", async (t) => {
  for (const tile of [BY_CHEST, NEAR_CHEST]) {
    const f = actor(t, STAGE_STEAL, tile);
    await click(f, CHEST);
    await unlock(f);
    h.ticks(f, 6);
    assert.equal(plushies(f), 1);
    assert.equal(h.stage(f), STAGE_CHEST);
  }
});

// Ours: no public recording shows any of these. Each packet is one the client sends.
test("a spell, a tablet and an Ectophial used in the action's own tick go first or not at all", async (t) => {
  for (const { items, use } of ESCAPES) {
    const f = actor(t, STAGE_CHEST, BY_DUNG, ["PLUSHY", ...items]);
    await click(f, DUNG);
    await use(f);
    h.ticks(f, 12);
    const planted = h.stage(f) === STAGE_PLANTED;
    assert.equal(plushies(f), planted ? 0 : 1, items[0]);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, items[0]);
    assert.equal(f.player.getPacketSender().getVarbit(BUSY_VARBIT), 0, items[0]);
  }
});

for (const [how, leave] of Object.entries(LEAVE)) {
  test(`dung: ${how} as the player stoops`, async (t) => {
    const f = actor(t, STAGE_CHEST, BY_DUNG, ["PLUSHY"]);
    await plant(f);
    leave(f);
    h.ticks(f, 10);
    // A teleport goes three ticks later: the plushy is in by then.
    const teleport = how.startsWith("a teleport");
    assert.equal(h.stage(f), teleport ? STAGE_PLANTED : STAGE_CHEST);
    assert.equal(f.player.getPacketSender().getVarbit(BUSY_VARBIT), 0);
    if (!how.includes("death")) assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  });

  test(`chest: ${how} as it unlocks`, async (t) => {
    const f = actor(t, STAGE_STEAL, BY_CHEST);
    await unlock(f);
    leave(f);
    h.ticks(f, 10);
    assert.equal(h.stage(f), STAGE_CHEST, "it stays unlocked");
    assert.equal(plushies(f), how.startsWith("a teleport") ? 1 : 0);
    assert.equal(f.player.getPacketSender().getVarbit(BUSY_VARBIT), 0);
  });
}

test("a player moved off as the chest unlocks finds the plushy on the next try", async (t) => {
  const f = actor(t, STAGE_STEAL, BY_CHEST);
  await unlock(f);
  LEAVE["being moved"](f);
  h.ticks(f, 4);
  f.player.moveTo(new core.Location(...BY_CHEST));
  h.ticks(f, 2);
  await click(f, CHEST);
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f).text, "You open the chest and find a plushy inside.");
  assert.equal(plushies(f), 1);
});

test("a walk away, or being moved in the arrive delay, opens and plants nothing", async (t) => {
  for (const [object, stage, tile] of [[CHEST, STAGE_STEAL, NEAR_CHEST], [DUNG, STAGE_CHEST, NEAR_DUNG]]) {
    const f = actor(t, stage, [tile[0] + 2, tile[1], 0], ["PLUSHY"]);
    await click(f, object);
    h.tick(f);
    await walk(f);
    h.ticks(f, 10);
    assert.deepEqual([lockUp(f), started(f, STOOP).length], [false, 0]);
    const g = actor(t, stage, tile, ["PLUSHY"]);
    await click(g, object);
    for (let i = 0; i < 6 && g.stepped === undefined; i++) h.tick(g);
    h.tick(g);
    g.player.moveTo(new core.Location(...AWAY, 0));
    h.ticks(g, 6);
    assert.deepEqual([lockUp(g), started(g, STOOP).length, h.stage(g)], [false, 0, stage]);
  }
});

test("cancelled tasks hold nobody, and a logout plants nothing", async (t) => {
  const f = actor(t, STAGE_CHEST, BY_DUNG, ["PLUSHY"]);
  await plant(f);
  core.TaskManager.cancelTasks(f.player);
  core.TaskManager.cancelTasks(f.player.getIndex());
  h.ticks(f, 3);
  assert.equal(h.stage(f), STAGE_PLANTED);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  const g = actor(t, STAGE_CHEST, BY_DUNG, ["PLUSHY"]);
  await plant(g);
  g.player.setRegistered(false);
  h.ticks(g, 4);
  assert.deepEqual([h.stage(g), plushies(g)], [STAGE_CHEST, 1]);
});
