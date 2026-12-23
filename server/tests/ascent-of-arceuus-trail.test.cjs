// Run after `yarn build`: node --test tests/ascent-of-arceuus-trail.test.cjs
//
// The Ascent of Arceuus: the ancient grave, the six searches of the trail and the trapped soul, tick by tick against
// six public rsprox.com recordings on normal worlds (docs/quests/the-ascent-of-arceuus/README.md). Real packets,
// every plugin, the real cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeHintArrow, encodeVarbit } = require("../dist/net/protocol/ClientProtocol");

const GRAVE = { id: 34602, at: [1347, 3736], beside: [1347, 3738, 0], from: [1345, 3740, 0] };
/** Each stop, the tile c8df92f4cf4b4463ae64a527ce666da5 searches it from, and one a few steps away. */
const STOPS = [
  { id: 34622, at: [1335, 3743], beside: [1335, 3742, 0], from: [1339, 3741, 0] },
  { id: 34623, at: [1317, 3750], beside: [1316, 3750, 0], from: [1321, 3749, 0] },
  { id: 34623, at: [1305, 3750], beside: [1305, 3751, 0], from: [1309, 3751, 0] },
  { id: 34621, at: [1287, 3750], beside: [1288, 3749, 0], from: [1291, 3750, 0] },
  { id: 34624, at: [1285, 3737], beside: [1287, 3738, 0], from: [1286, 3742, 0] },
  { id: 34625, at: [1281, 3725], beside: [1283, 3725, 0], from: [1285, 3729, 0] },
];
const PLANT = "The plant has been disturbed recently. Something came this way.";
const STUMP = "The tree stump has been disturbed recently. Something came this way.";
const JUMPS_OUT = "A trapped soul that was lurking in the plants jumps out and attacks you!";
const UNDER_ATTACK = "You can't do that while you're under attack!";
const FOUND = [PLANT, PLANT, PLANT, STUMP, PLANT, JUMPS_OUT];
const GRAVE_BOX = "The grave is empty but it looks to have been disturbed recently. There are some tracks leading away from it.";
const SEARCH = 5216; // hunting_searching_bushes
const STAGE_VARBIT = 7856;
const TRAIL_VARBITS = [7859, 7860, 7861, 7862, 7863, 7864];
const BUSY = 12393, HINT_ARROW = 14192;
const TRAIL = "quest.the_ascent_of_arceuus.trail";
const TRAPPED_SOUL = 8514;
const STRUCK = 918; // zombie_attack, the soul's attack
const MAGIC_LEVEL = 25;
let core;

before(async () => {
  h.key = "the_ascent_of_arceuus";
  await h.setup([GRAVE.at, ...STOPS.map(({ at }) => at)], { definitions: true });
  core = h.core;
  // The server's own turn: tasks, packets, steps, arrivals, combat and NPCs in their real order.
  h.tick = (f) => {
    f.tick++;
    const was = where(f).join();
    core.World.process();
    if (where(f).join() !== was) f.stepped = f.tick;
  };
});
after(h.teardown);

const where = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const souls = (f) => [...core.World.getNpcs()].filter((npc) => npc?.getId?.() === TRAPPED_SOUL && npc.isRegistered() && npc.getOwner?.() === f.player);

function actor(t, at, stage, trail = 0) {
  const f = h.actor(t, { stage, at, done: ["client_of_kourend"], attributes: { [TRAIL]: trail } });
  const session = f.player.getSession();
  session.setTurnPacketProcessor(() => f.connection.processTurnPackets());
  f.packets = [];
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { f.packets.push({ tick: f.tick, packet: Buffer.from(packet) }); return send(packet); };
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  h.ticks(f, 2);
  f.calls.length = 0;
  t.after(() => h.ticks(f, 5));
  return f;
}
const click = (f, { id, at: [x, y] }) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const walk = (f, [x, y]) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0 }]);
const said = (f, text) => f.messages.filter((message) => message.text === text).map(({ tick }) => tick);
const searches = (f) => f.animations.filter(({ id }) => id === SEARCH).map(({ tick }) => tick);
const varbits = (f, ids) => f.calls.filter(({ name, args }) => name === "sendVarbit" && ids.includes(args[0]));
/** The ticks on which the client was sent this packet. */
const sent = (f, packet) => f.packets.filter((entry) => entry.packet.equals(Buffer.from(packet))).map(({ tick }) => tick);
const free = (f) => !f.player.getMovementQueue().isMovementBlocked() && f.player.getPacketSender().getVarbit(BUSY) === 0;
function untilSearching(f, count = 1) {
  for (let i = 0; i < 15 && searches(f).length < count; i++) h.tick(f);
  assert.equal(searches(f).length, count, "searching");
  return searches(f).at(-1);
}
function untilBox(f) {
  for (let i = 0; i < 15 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f)?.text, GRAVE_BOX);
  return f.tick;
}

// c8df92f4cf4b4463ae64a527ce666da5 ticks 1332-1334, ec0ac4a8dcc448f7881f9295ec3c5f49 ticks 4292-4294 (walked);
// 58d96786c5ea4535bc5b0f6f51a45e55 tick 1568 and 521d9861c8cf4d6b88f819b244ae9ee6 tick 1275 (already there).
test("the grave's box, stage 9 and the first tracks come together: two ticks after the last step, or at once from beside it", async (t) => {
  for (const at of [GRAVE.from, GRAVE.beside]) {
    const f = actor(t, at, 8);
    await click(f, GRAVE);
    const clicked = f.tick;
    const opened = untilBox(f);
    if (at === GRAVE.from) assert.equal(opened - f.stepped, 2);
    else assert.equal(opened, clicked + 1, "the tick the click is handled");
    assert.equal(h.stage(f), 9);
    assert.deepEqual(varbits(f, [STAGE_VARBIT, TRAIL_VARBITS[0]]).filter(({ args }) => args[1]).map(({ tick, args }) => [tick, ...args]),
      [[opened, STAGE_VARBIT, 9], [opened, TRAIL_VARBITS[0], 1]]);
    assert.deepEqual(f.messages.filter(({ text }) => text === GRAVE_BOX).map(({ tick }) => tick), [opened], "and its chat copy");
    await h.continueLine(f);
    assert.equal(h.shown(f), null);
  }
});

// c8df92f4cf4b4463ae64a527ce666da5 ticks 1354-1434: six searches, each right after a walk.
test("every stop, walked up to: searched two ticks after the last step, and its find two ticks on", async (t) => {
  for (const [index, stop] of STOPS.entries()) {
    const f = actor(t, stop.from, 9, index);
    await click(f, stop);
    const from = untilSearching(f);
    assert.equal(from - f.stepped, 2, `stop ${index + 1}`);
    h.ticks(f, 4);
    assert.deepEqual(said(f, FOUND[index]), [from + 2], `stop ${index + 1}`);
    assert.deepEqual(varbits(f, [BUSY]).map(({ tick, args }) => [tick - from, args[1]]), [[0, 1], [2, 0]]);
    if (index < 5) assert.deepEqual(varbits(f, [TRAIL_VARBITS[index + 1]]).filter(({ args }) => args[1]).map(({ tick }) => tick), [from + 2]);
    assert.equal(h.stage(f), index < 5 ? 9 : 10);
  }
});

// ec0ac4a8dcc448f7881f9295ec3c5f49 ticks 4339-4341 (the second stop) and 4417-4419 (the last).
test("from beside a stop the search starts at once, busy from the next tick", async (t) => {
  for (const [index, stop] of STOPS.entries()) {
    const f = actor(t, stop.beside, 9, index);
    await click(f, stop);
    const clicked = f.tick;
    const from = untilSearching(f);
    assert.equal(from, clicked + 1, "the tick the click is handled");
    h.ticks(f, 4);
    assert.deepEqual(said(f, FOUND[index]), [from + 2]);
    assert.deepEqual(varbits(f, [BUSY]).map(({ tick, args }) => [tick - from, args[1]]), [[1, 1], [2, 0]]);
  }
});

// c8df92f4cf4b4463ae64a527ce666da5 ticks 1434-1435, ec0ac4a8dcc448f7881f9295ec3c5f49 ticks 4419-4423.
test("the last search brings out the soul under an arrow; it strikes a tick later, and the plants wait", async (t) => {
  const f = actor(t, STOPS[5].beside, 9, 5);
  await click(f, STOPS[5]);
  const out = untilSearching(f) + 2;
  h.ticks(f, 2);
  assert.deepEqual([f.tick, said(f, JUMPS_OUT)], [out, [out]]);
  const [soul, ...others] = souls(f);
  assert.equal(others.length, 0);
  assert.deepEqual(sent(f, encodeHintArrow(1, soul.getIndex(), 0, 0)), [out], "the arrow over it");
  assert.deepEqual(sent(f, encodeVarbit(HINT_ARROW, 7)), [out]);
  assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendSoundEffect" && args[0] === STRUCK), []);
  h.tick(f);
  assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendSoundEffect" && args[0] === STRUCK).map(({ tick }) => tick), [out + 1], "its first attack");
  await click(f, STOPS[5]);
  h.ticks(f, 3);
  assert.equal(said(f, UNDER_ATTACK).length, 1);
  assert.equal(searches(f).length, 1);
});

const PLANT_AT = STOPS[5].at;
/** Every tile the last plant can be searched from: two on each side. */
const SIDES = [[1283, 3725], [1283, 3726], [1281, 3727], [1282, 3727], [1280, 3725], [1280, 3726], [1281, 3724], [1282, 3724]];
/** Where the six recordings have the player and the soul: c8df92f4, ec0ac4a8, 58d96786, 3191da84, f9557f42 and 521d9861. */
const RECORDED = [[[1283, 3725], [1283, 3727]], [[1283, 3725], [1284, 3727]], [[1282, 3727], [1281, 3727]], [[1282, 3727], [1283, 3729]], [[1281, 3727], [1282, 3729]], [[1280, 3726], [1281, 3727]]];
const tileOf = (npc) => [npc.getLocation().getX(), npc.getLocation().getY()];
const struck = (f) => f.calls.filter(({ name, args }) => name === "sendSoundEffect" && args[0] === STRUCK).map(({ tick }) => tick);
const ARROW_OFF = encodeHintArrow(0, 0, 0, 0);
/** The soul brought out by the last search; `roll` stands in for the plugin's own Math.random. */
async function bringOut(t, from, roll) {
  const f = actor(t, [...from, 0], 9, 5);
  const real = Math.random;
  const mock = roll === undefined ? null
    : t.mock.method(Math, "random", () => (String(new Error().stack).includes("AscentOfArceuus.Quest.js") ? roll : real()));
  await click(f, STOPS[5]);
  const out = untilSearching(f) + 2;
  h.ticks(f, 2);
  mock?.mock.restore();
  assert.equal(souls(f).length, 1);
  return { f, soul: souls(f)[0], out };
}
const remove = (soul) => core.World.getNpcs().remove(soul);

test("from every side of the plant, wherever it comes out, the soul is within two tiles and strikes on the next tick", async (t) => {
  const ROLLS = 24;
  for (const from of SIDES) {
    const tiles = new Map();
    for (let i = 0; i < ROLLS; i++) {
      const { f, soul, out } = await bringOut(t, from, i / ROLLS);
      const at = tileOf(soul), away = Math.max(Math.abs(at[0] - from[0]), Math.abs(at[1] - from[1]));
      assert.ok(away === 1 || away === 2, `${from} -> ${at}`);
      assert.ok(at[0] < PLANT_AT[0] || at[0] > PLANT_AT[0] + 1 || at[1] < PLANT_AT[1] || at[1] > PLANT_AT[1] + 1, "not in the plant");
      h.tick(f);
      assert.deepEqual(struck(f), [out + 1], `${from} -> ${at}`);
      tiles.set(at.join(), at);
      f.player.moveTo(new core.Location(3222, 3218, 0));
      h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
      h.tick(f);
      core.World.getPlayers().remove(f.player);
    }
    assert.ok(tiles.size > 3 && tiles.size < ROLLS, `${from}: ${tiles.size} tiles`);
    for (const [, soulAt] of RECORDED.filter(([player]) => player.join() === from.join())) {
      assert.ok(tiles.has(soulAt.join()), `${from} -> ${soulAt}, as recorded`);
    }
  }
});

const LONG_FIGHT_TICKS = 300;
const attack = (f, npc) => f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 2 }]);
/** What kills the soul, each but the first with the player never attacking and nobody given the kill. */
const KILLS = {
  "the player's own blows": (f, soul) => attack(f, soul),
  "a ring of recoil": (f) => f.player.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(core.ItemIdentifiers.RING_OF_RECOIL, 1)),
  "Vengeance": (f) => f.player.setHasVengeance(true),
  "damage that is no player's (poison and venom do not take on it)": (f, soul) => {
    assert.equal(core.CombatFactory.poisonEntity(soul, 30), false);
    soul.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(1, core.HitMask.RED)]);
  },
};
for (const [what, start] of Object.entries(KILLS)) {
  test(`the soul killed by ${what}: stage 11 and the arrow gone as it leaves the world`, async (t) => {
    const { f, soul } = await bringOut(t, [1283, 3725]);
    f.player.setAutoRetaliate(false);
    const skills = f.player.getSkillManager();
    for (const skill of [core.Skill.HITPOINTS, core.Skill.ATTACK, core.Skill.STRENGTH]) {
      skills.setMaxLevels(skill, 99);
      skills.setCurrentLevel(skill, 99, false);
    }
    soul.setHitpoints(1);
    await start(f, soul);
    let killed = null, gone = null;
    for (let i = 0; i < LONG_FIGHT_TICKS && gone === null; i++) {
      h.tick(f);
      f.player.setHitpoints(99);
      if (killed === null && soul.getHitpoints() <= 0) {
        killed = f.tick;
        assert.equal(soul.getCombat().damageMapContains(f.player), what === "the player's own blows", "who gets the kill");
      }
      if (!soul.isRegistered()) gone = f.tick;
      else assert.equal(h.stage(f), 10);
    }
    assert.ok(killed !== null && gone !== null, "it died");
    h.ticks(f, 1);
    assert.equal(h.stage(f), 11);
    const freed = varbits(f, [STAGE_VARBIT]).filter(({ args }) => args[1] === 11).map(({ tick }) => tick);
    assert.deepEqual(freed, [gone], "stage 11 on the tick it goes, as live");
    assert.deepEqual(sent(f, ARROW_OFF), [gone]);
    h.ticks(f, 3);
    assert.deepEqual(souls(f), []);
  });
}

test("a player who logs out as the soul falls has freed it; one who logs out before has not", async (t) => {
  for (const [hitpoints, stage] of [[0, 11], [5, 10]]) {
    const { f, soul } = await bringOut(t, [1283, 3725]);
    soul.setHitpoints(hitpoints);
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    assert.equal(h.stage(f), stage);
    h.ticks(f, 6);
    assert.deepEqual([h.stage(f), souls(f)], [stage, []]);
  }
});

test("a soul taken out of the world alive comes back", async (t) => {
  const { f, soul } = await bringOut(t, [1283, 3725]);
  remove(soul);
  h.ticks(f, 2);
  assert.equal(h.stage(f), 10);
  assert.equal(souls(f).length, 1);
  assert.notEqual(souls(f)[0], soul);
  assert.equal(sent(f, ARROW_OFF).length, 1);
});

// 69c9c9da099a4a46807693a128acd551 ticks 2923-2954: another player's soul, seen from 15 tiles off. Whom it can fight is ours.
test("everyone sees the soul, and only its owner fights it", async (t) => {
  const other = actor(t, [1285, 3727, 0], 14);
  const { f, soul } = await bringOut(t, [1283, 3725]);
  h.ticks(f, 1);
  assert.ok(other.player.getLocalNpcs().includes(soul), "in the bystander's view");
  assert.deepEqual(sent(other, encodeHintArrow(1, soul.getIndex(), 0, 0)), [], "no arrow for them");
  await attack(other, soul);
  h.ticks(f, 8);
  assert.equal(soul.getCombat().damageMapContains(other.player), false);
  assert.equal(soul.getCombat().getTarget(), f.player);
  assert.deepEqual(struck(other), []);
});

test("clicks during a search do nothing, and two in one tick search once", async (t) => {
  const f = actor(t, STOPS[1].beside, 9, 1);
  await click(f, STOPS[1]);
  await click(f, STOPS[1]);
  untilSearching(f);
  await walk(f, [1312, 3750]);
  h.tick(f);
  await click(f, STOPS[1]);
  assert.deepEqual(where(f), STOPS[1].beside);
  h.ticks(f, 5);
  assert.deepEqual([searches(f).length, said(f, PLANT).length, f.player.getAttribute(TRAIL)], [1, 1, 2]);
  await walk(f, [1312, 3750]);
  h.ticks(f, 3);
  assert.notDeepEqual(where(f), STOPS[1].beside, "free to walk");
});

// Ours: no public recording inspects these. As on main, nothing happens.
test("a stop out of order, one already searched, and the grave again are not searched", async (t) => {
  for (const [stop, trail, stage] of [[STOPS[2], 1, 9], [STOPS[0], 1, 9], [STOPS[5], 4, 9], [STOPS[0], 0, 8], [GRAVE, 1, 9]]) {
    const f = actor(t, stop.beside, stage, trail);
    await click(f, stop);
    h.ticks(f, 5);
    assert.deepEqual([searches(f), f.messages.filter(({ text }) => !text.startsWith("You have unlocked")), f.player.getAttribute(TRAIL), h.stage(f), h.shown(f)], [[], [], trail, stage, null]);
  }
});

const useItem = (name, option) => (f) => {
  const itemId = core.ItemIdentifiers[name];
  return f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: f.player.getInventory().getSlotForItemId(itemId), itemId, option }]);
};
const ESCAPES = {
  "the Varrock Teleport spell": {
    items: ["LAW_RUNE", "AIR_RUNE", "AIR_RUNE", "AIR_RUNE", "FIRE_RUNE"],
    use: (f) => {
      const { widgetId } = core.CacheDefinitions.getSpellByName("Varrock Teleport");
      return f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1 }]);
    },
  },
  "a Varrock teleport tablet": { items: ["VARROCK_TELEPORT"], use: useItem("VARROCK_TELEPORT", "Break") },
  "an Ectophial": { items: ["ECTOPHIAL"], use: useItem("ECTOPHIAL", "Empty") },
};
for (const [what, { items, use }] of Object.entries(ESCAPES)) {
  // Ours: no public recording tries one here.
  test(`${what} is refused and kept during a search, and works after it; used in the click's own tick it goes first`, async (t) => {
    for (const handled of [1, 0]) {
      const f = actor(t, STOPS[0].beside, 9, 0);
      f.player.getSkillManager().setMaxLevels(core.Skill.MAGIC, MAGIC_LEVEL);
      f.player.getSkillManager().setCurrentLevel(core.Skill.MAGIC, MAGIC_LEVEL, false);
      for (const name of items) f.player.getInventory().add(new core.Item(core.ItemIdentifiers[name], 1), false);
      const carried = () => items.map((name) => f.player.getInventory().getAmount(core.ItemIdentifiers[name]));
      const before = carried();
      await click(f, STOPS[0]);
      if (handled) {
        untilSearching(f);
        await use(f);
        h.ticks(f, 5);
        assert.deepEqual([carried(), where(f), f.player.getAttribute(TRAIL)], [before, STOPS[0].beside, 1]);
      }
      await use(f);
      h.ticks(f, 10);
      assert.notDeepEqual(where(f), STOPS[0].beside, "teleported");
      assert.equal(f.player.getAttribute(TRAIL), handled);
      assert.equal(said(f, PLANT).length, handled);
      assert.ok(free(f));
    }
  });
}

const LUMBRIDGE = [3222, 3218, 0];
const LEAVE = {
  "a teleport the player does not cast": (f) => core.TeleportHandler.teleport(f.player, new core.Location(...LUMBRIDGE), core.TeleportType.NORMAL, false),
  "being moved": (f) => f.player.moveTo(new core.Location(...LUMBRIDGE)),
  "a death": (f) => f.player.setHitpoints(0),
  "a logout": (f) => f.player.setRegistered(false),
};
for (const [how, leave] of Object.entries(LEAVE)) {
  test(`${how} in the arrive delay or during the search finds nothing`, async (t) => {
    for (const during of ["the delay", "the search"]) {
      if (how.startsWith("a teleport") && during === "the search") continue; // it takes three ticks to go, so the search is over first
      const f = actor(t, STOPS[5].from, 9, 5);
      await click(f, STOPS[5]);
      if (during === "the delay") {
        for (let i = 0; i < 15 && !(f.stepped === f.tick - 1 && !f.player.getMovementQueue().size()); i++) h.tick(f);
        assert.deepEqual(searches(f), [], "not searching yet");
      } else untilSearching(f);
      leave(f);
      h.ticks(f, 6);
      if (during === "the delay" && how !== "a teleport the player does not cast") assert.deepEqual(searches(f), []);
      assert.deepEqual([said(f, JUMPS_OUT), h.stage(f), souls(f)], [[], 9, []], `${how}, ${during}`);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
      f.player.setRegistered(true);
    }
  });
}

test("a walk click before the arrival calls the search off; stepping off and back starts none", async (t) => {
  const f = actor(t, STOPS[0].from, 9, 0);
  await click(f, STOPS[0]);
  h.tick(f);
  await walk(f, [1341, 3741]);
  h.ticks(f, 4);
  await walk(f, STOPS[0].beside);
  h.ticks(f, 8);
  assert.deepEqual([where(f), searches(f)], [STOPS[0].beside, []]);
});

test("cancelling the player's tasks during a search holds nobody", async (t) => {
  const f = actor(t, STOPS[0].beside, 9, 0);
  await click(f, STOPS[0]);
  untilSearching(f);
  core.TaskManager.cancelTasks(f.player);
  core.TaskManager.cancelTasks(f.player.getIndex());
  h.ticks(f, 4);
  assert.ok(free(f));
  assert.equal(f.player.getAttribute(TRAIL), 1);
});

// Ours, as on main: no public recording logs out here.
test("a player who logs back in with the soul out finds it south of the plant, and its death frees it", async (t) => {
  const f = actor(t, STOPS[5].beside, 10, 6);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.tick(f);
  const [soul] = souls(f);
  assert.deepEqual(tileOf(soul), [1281, 3724]);
  soul.setHitpoints(0);
  h.ticks(f, 8);
  assert.deepEqual([h.stage(f), souls(f)], [11, []]);
});
