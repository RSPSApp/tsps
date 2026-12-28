// Run after `yarn build`: node --test tests/ribbiting-tale-pond.test.cjs
//
// The orange tree and the lily pad in The Ribbiting Tale of a Lily Pad Labour Dispute, against four public rsprox.com
// recordings on normal worlds: 00f9e47ab3884a55b2c1fd82c66653b4, 5c233a3a07df4e2fa5e7d38ec2bddf4c,
// ebad4536d9a847b387ba6cc5a537950c and 1cd8a386473d4f2b84efdddabdd26aea. Real packets, every plugin, the real cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const TREE = { id: 52977, x: 1695, y: 2980 }, PAD = { id: 50891, x: 1692, y: 2983 };
const BY_TREE = [1696, 2982, 0], NEAR_TREE = [1697, 2983, 0]; // the tiles of 00f9e47a and, one step off, 1cd8a386
const BY_PAD = [1694, 2983, 0], NEAR_PAD = [1696, 2982, 0];
const AWAY = [1700, 2986];
const STAGE_TREE = 10, STAGE_CHOPPED = 12, STAGE_SABOTAGED = 14;
const BUSY_VARBIT = 12393, MINIMAP_VARBIT = 6719;
const CHOP = 2846; // a dragon axe, as 00f9e47a and 1cd8a386 swing
const STOOP = 827, THROW = 385;
const FELL = 2734, THROWN = 2708;
const MESSAGE_BOX = 229, BOX_CONTINUE = (MESSAGE_BOX << 16) | 4;
const SWING = "You swing your axe at the tree.";
const STONE = "You pick up a small stone from the shore and throw it at the lily pad. It leaves a barely noticeable hole in it.";
const HELD_TICKS = 4;
/** A packet is handled the tick after the harness sends it, so these many ticks of packets meet a held player. */
const LAST_HELD = HELD_TICKS - 1;
const LEVEL = 61;
let core;

before(async () => {
  h.key = "the_ribbiting_tale_of_a_lily_pad_labour_dispute";
  await h.setup([[1692, 2983]], { definitions: true });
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
const chatUp = (f) => f.player.getPacketSender().getChatboxGroupId() >= 0;
const boxUp = (f) => f.player.getPacketSender().getChatboxGroupId() === MESSAGE_BOX;

function actor(t, stage, tile, items = []) {
  const f = h.actor(t, { stage, at: tile, done: ["children_of_the_sun"], items: ["DRAGON_AXE", ...items].map((name) => core.ItemIdentifiers[name]) });
  for (const skill of [core.Skill.WOODCUTTING, core.Skill.MAGIC]) {
    f.player.getSkillManager().setMaxLevels(skill, LEVEL);
    f.player.getSkillManager().setCurrentLevel(skill, LEVEL, false);
  }
  const sender = f.player.getPacketSender(), send = sender.sendVarbit;
  f.busy = []; // the harness notes outermost calls only, and `busy` goes off inside the removal that closes the box
  sender.sendVarbit = function (id, value, ...rest) { if (id === BUSY_VARBIT) f.busy.push([f.tick, value]); return send.call(this, id, value, ...rest); };
  h.ticks(f, 3);
  return f;
}
const SCENES = {
  tree: { object: TREE, stage: STAGE_TREE, next: STAGE_CHOPPED, by: BY_TREE, starts: CHOP },
  pad: { object: PAD, stage: STAGE_SABOTAGED - 2, next: STAGE_SABOTAGED, by: BY_PAD, starts: STOOP },
};
/** Clicks and runs until the action starts; its tick. */
async function start(f, { object, starts }) {
  await click(f, object);
  for (let i = 0; i < 12 && !started(f, starts).length; i++) h.tick(f);
  assert.equal(started(f, starts).length, 1);
  return started(f, starts)[0];
}
const started = (f, animation) => f.animations.filter(({ id }) => id === animation).map(({ tick }) => tick);
const until = (f, tick) => { while (f.tick < tick) h.tick(f); };
/** What the action sends, in ticks from its start. */
function scene(f, from) {
  const varbits = (id) => f.calls.filter(({ name, args, tick }) => name === "sendVarbit" && args[0] === id && tick >= from).map(({ args, tick }) => [tick - from, args[1]]);
  return {
    animations: f.animations.filter(({ tick }) => tick >= from).map(({ id, tick }) => [tick - from, id === 65535 ? -1 : id]),
    sounds: f.calls.filter(({ name, args }) => name === "sendSoundEffect" && [FELL, THROWN].includes(args[0])).map(({ args, tick }) => [tick - from, args[0], args[2]]),
    busy: f.busy.filter(([tick]) => tick >= from).map(([tick, on]) => [tick - from, on]),
    minimap: varbits(MINIMAP_VARBIT),
  };
}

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

// 00f9e47a ticks 807-812, 5c233a3a 747-752, ebad4536 4955-4960.
test("a player beside the tree swings on the click, and it falls four ticks later", async (t) => {
  const f = actor(t, STAGE_TREE, BY_TREE);
  const clicked = f.tick;
  const from = await start(f, SCENES.tree);
  assert.equal(from, clicked + 1, "the tick the click is handled");
  until(f, from + 3);
  assert.equal(h.stage(f), STAGE_TREE);
  until(f, from + 8);
  assert.deepEqual(scene(f, from), { animations: [[0, CHOP], [4, -1]], sounds: [[4, FELL, 0]], busy: [[1, 1]], minimap: [] });
  assert.deepEqual(f.messages.filter(({ text }) => text === SWING).map(({ tick }) => tick - from), [0]);
  assert.equal(h.stage(f), STAGE_CHOPPED);
  assert.deepEqual([h.shown(f).who, h.shown(f).text], ["Jane", "Look! Oranges!"]);
  // `busy` stays with her line: on at 809 and off at 816 in 00f9e47a, as a walk closes it.
  await walk(f);
  h.tick(f);
  assert.equal(chatUp(f), false);
  assert.deepEqual(scene(f, from).busy, [[1, 1], [f.tick - from, 0]]);
});

// 1cd8a386 ticks 7754-7760: the last step at 7754, the swing at 7756.
test("a player who walks up swings two ticks after the last step", async (t) => {
  const f = actor(t, STAGE_TREE, NEAR_TREE);
  const from = await start(f, SCENES.tree);
  assert.equal(from - f.stepped, 2);
  until(f, from + 8);
  assert.deepEqual(scene(f, from).busy, [[0, 1]]);
  assert.equal(h.stage(f), STAGE_CHOPPED);
});

// 00f9e47a ticks 816-825, 5c233a3a 765-775, 1cd8a386 7766-7780; ebad4536 4975-4983 throws from (1694, 2981).
test("the stone's box waits without its continue until the stone has hit, then for the player", async (t) => {
  const f = actor(t, STAGE_CHOPPED, NEAR_PAD);
  const from = await start(f, SCENES.pad);
  assert.deepEqual(at(f), BY_PAD.slice(0, 2));
  assert.equal(from - f.stepped, 1, "the tick after the last step, with no arrive delay");
  assert.equal(boxUp(f), true, "the box is up at once");
  const continues = () => f.calls.filter(({ name, args }) => name === "sendString" && args[1] === BOX_CONTINUE && args[0]).map(({ tick }) => tick - from);
  until(f, from + 3);
  assert.deepEqual([continues(), h.stage(f)], [[], STAGE_CHOPPED]);
  until(f, from + 9);
  assert.deepEqual([continues(), h.stage(f)], [[4], STAGE_SABOTAGED]);
  assert.deepEqual(scene(f, from), { animations: [[0, STOOP], [2, THROW]], sounds: [[1, THROWN, 20]], busy: [[0, 1]], minimap: [] });
  assert.equal(h.shown(f).text, STONE, "still up");
  assert.deepEqual(f.messages.filter(({ text, type }) => text === STONE && type === undefined), [], "it is no chat line");
  await h.continueLine(f);
  assert.equal(boxUp(f), false);
  assert.deepEqual(scene(f, from).busy, [[0, 1], [f.tick - from, 0]], "off as the box is continued (817 and 825)");
});

// 00f9e47a closes the stone's box with its continue and Jane's line with a walk. The rest is ours.
const CLOSES = {
  "a continue": (f) => h.continueLine(f),
  "a walk": walk,
  "Escape": (f) => f.connection.dispatch([{ type: "interface_close" }]),
  "a removal by other content": (f) => f.player.getPacketSender().sendInterfaceRemoval(),
  "a teleport the player does not cast": (f) => LEAVE["a teleport the player does not cast"](f),
};
for (const [name, scenery] of Object.entries(SCENES)) {
  test(`${name}: busy goes off once, on the tick the chat box closes, however it does`, async (t) => {
    for (const [how, close] of Object.entries(CLOSES)) {
      const f = actor(t, scenery.stage, scenery.by);
      const from = await start(f, scenery);
      until(f, from + 8);
      assert.equal(chatUp(f), true, how);
      assert.equal(scene(f, from).busy.at(-1)[1], 1, how);
      await close(f);
      for (let i = 0; i < 12 && chatUp(f); i++) h.tick(f);
      const closed = f.tick;
      assert.equal(chatUp(f), false, how);
      h.ticks(f, 4);
      const [off, ...rest] = scene(f, from).busy.slice(1);
      assert.deepEqual(off, [closed - from, 0], how);
      // The shared teleport then sends a `busy` of its own, on and off.
      assert.deepEqual(rest.map(([, on]) => on), how.startsWith("a teleport") ? [1, 0] : [], how);
    }
  });
}

// ebad4536 tick 4975.
test("a player already in range throws on the click", async (t) => {
  const f = actor(t, STAGE_CHOPPED, [1694, 2981, 0]);
  const clicked = f.tick;
  assert.equal(await start(f, SCENES.pad), clicked + 1);
  assert.deepEqual(at(f), [1694, 2981]);
});

// 00f9e47a clicks the pad again at tick 820. The walk and the continue are ours.
for (const [name, scenery] of Object.entries(SCENES)) {
  test(`${name}: clicks do nothing until it is done, and then the player walks`, async (t) => {
    const f = actor(t, scenery.stage, scenery.by);
    const from = await start(f, scenery);
    for (let tick = 0; tick < LAST_HELD; tick++) {
      await click(f, scenery.object);
      await walk(f);
      await f.connection.dispatch([{ type: "dialogue_continue", widgetId: BOX_CONTINUE, childIndex: -1 }]);
      h.tick(f);
      assert.deepEqual(at(f), scenery.by.slice(0, 2));
      assert.equal(boxUp(f), name === "pad");
    }
    until(f, from + 6);
    assert.equal(h.stage(f), scenery.next);
    assert.equal(started(f, scenery.starts).length, 1);
    await walk(f);
    h.ticks(f, 4);
    assert.notDeepEqual(at(f), scenery.by.slice(0, 2));
  });

  test(`${name}: two clicks in one tick start it once`, async (t) => {
    const f = actor(t, scenery.stage, scenery.by);
    await click(f, scenery.object);
    await start(f, scenery);
    h.ticks(f, 8);
    assert.equal(started(f, scenery.starts).length, 1);
    assert.equal(h.stage(f), scenery.next);
  });

  // Ours: no public recording shows a teleport tried meanwhile. Each packet is one the client sends.
  test(`${name}: a spell, a tablet and an Ectophial are refused and not used up meanwhile`, async (t) => {
    for (const { items, use } of ESCAPES) {
      for (let tick = 0; tick < LAST_HELD; tick++) {
        const f = actor(t, scenery.stage, scenery.by, items);
        const carried = () => items.map((item) => f.player.getInventory().getAmount(core.ItemIdentifiers[item]));
        const before = carried();
        const from = await start(f, scenery);
        until(f, from + tick);
        await use(f);
        until(f, from + 5);
        assert.deepEqual([carried(), at(f), h.stage(f)], [before, scenery.by.slice(0, 2), scenery.next], `${items[0]} ${tick}`);
        await use(f);
        h.ticks(f, 9);
        assert.notDeepEqual(at(f), scenery.by.slice(0, 2), "the same packet teleports");
      }
    }
  });

  for (const [how, leave] of Object.entries(LEAVE)) {
    test(`${name}: ${how} part-way ends it, with nothing done and the player free`, async (t) => {
      // A teleport takes three ticks to go: started later, the player is still there as it ends.
      for (const ticks of how.startsWith("a teleport") ? [0] : [0, 1, 2, 3]) {
        const f = actor(t, scenery.stage, scenery.by);
        const from = await start(f, scenery);
        until(f, from + ticks);
        leave(f);
        h.ticks(f, 10);
        assert.equal(h.stage(f), scenery.stage, `${ticks}`);
        assert.equal(h.shown(f), null, `${ticks}`);
        assert.equal(f.player.getPacketSender().getVarbit(BUSY_VARBIT), 0);
        if (how === "being moved") assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
      }
    });
  }

  test(`${name}: cancelling the player's tasks part-way holds nobody`, async (t) => {
    const f = actor(t, scenery.stage, scenery.by);
    await start(f, scenery);
    core.TaskManager.cancelTasks(f.player);
    core.TaskManager.cancelTasks(f.player.getIndex());
    h.ticks(f, 6);
    assert.equal(h.stage(f), scenery.next);
    await walk(f);
    h.ticks(f, 4);
    assert.notDeepEqual(at(f), scenery.by.slice(0, 2));
  });

  test(`${name}: a logout part-way does nothing more`, async (t) => {
    const f = actor(t, scenery.stage, scenery.by);
    await start(f, scenery);
    f.player.setRegistered(false);
    h.ticks(f, 8);
    assert.equal(h.stage(f), scenery.stage);
  });
}

test("a walk away from the tree during the walk-up, or being moved in the arrive delay, chops nothing", async (t) => {
  const f = actor(t, STAGE_TREE, [1699, 2986, 0]);
  await click(f, TREE);
  h.tick(f);
  await walk(f);
  h.ticks(f, 10);
  assert.deepEqual(started(f, CHOP), []);
  const g = actor(t, STAGE_TREE, NEAR_TREE);
  await click(g, TREE);
  for (let i = 0; i < 6 && g.stepped === undefined; i++) h.tick(g);
  h.tick(g);
  g.player.moveTo(new core.Location(...AWAY, 0));
  h.ticks(g, 8);
  assert.deepEqual([started(g, CHOP), h.stage(g)], [[], STAGE_TREE]);
});

test("a walk away on the pad's last step throws nothing, and two clicks on the walk-up throw once", async (t) => {
  const f = actor(t, STAGE_CHOPPED, NEAR_PAD);
  await click(f, PAD);
  for (let i = 0; i < 6 && f.stepped === undefined; i++) h.tick(f);
  f.player.moveTo(new core.Location(...AWAY, 0));
  h.ticks(f, 8);
  assert.deepEqual([started(f, STOOP), h.stage(f)], [[], STAGE_CHOPPED]);
  const g = actor(t, STAGE_CHOPPED, NEAR_PAD);
  await click(g, PAD);
  await click(g, PAD);
  h.tick(g);
  await click(g, PAD);
  h.ticks(g, 8);
  assert.deepEqual([started(g, STOOP).length, started(g, THROW).length, h.stage(g)], [1, 1, STAGE_SABOTAGED]);
});
