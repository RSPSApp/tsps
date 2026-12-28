// Run after `yarn build`: node --test tests/queen-of-thieves-chest.test.cjs
//
// Councillor Hughes' chest in The Queen of Thieves, against five public rsprox.com recordings on normal worlds
// (docs/quests/the-queen-of-thieves/README.md). Real packets, every plugin, the real cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const CHEST = [1681, 3677];
const CLOSED = 10084, OPEN = 31711;
const BESIDE = [1681, 3678, 1];
const APPROACH = [1678, 3681, 1];
const LETTER = 21774;
const TRY = 537, TAKE = 536; // human_lockedchest, human_openchest
const UNLOCKED = 52, SHUT = 51; // chest_open, chest_close
const BUSY_VARBIT = 12393;
const STAGE_SEARCH = 8, STAGE_FOUND = 9;
const LOCKED = 2402;
const CLOSES = 6; // ticks from the attempt to the closed chest
const MAGIC_LEVEL = 25;
const TRYING = "You attempt to picklock the chest.";
const STOLEN = "You steal an important looking letter.";
let core;

before(async () => {
  h.key = "the_queen_of_thieves";
  await h.setup([CHEST], { definitions: true });
  core = h.core;
  // The server's order (Player.process): the player steps, then looks for an arrival. The harness looks first.
  h.tick = (f) => {
    f.tick++;
    core.World.processCycle++;
    core.TaskManager.process();
    for (const g of [f, ...(f.others ?? [])]) {
      g.tick = f.tick;
      g.connection.processTurnPackets();
      const { x, y } = where(g);
      g.player.getMovementQueue().process();
      if (where(g).x !== x || where(g).y !== y) g.stepped = g.tick;
      core.TaskManager.processWalkTo(g.player.getIndex());
      AreaManager.process(g.player);
      g.player.getSession().flushClient(core.World.processCycle);
      g.player.resetUpdating();
      g.objects.push([g.tick, chestAt(OPEN) ? "open" : "closed"]);
    }
  };
});
after(h.teardown);

const where = (f) => ({ x: f.player.getLocation().getX(), y: f.player.getLocation().getY() });
const chestAt = (id) => core.MapObjects.get(id, new core.Location(...CHEST, 1), null);
const letters = (f) => f.player.getInventory().getAmount(LETTER);

function actor(t, at, stage = STAGE_SEARCH) {
  const f = h.actor(t, { stage, at, done: ["client_of_kourend"] });
  f.objects = [];
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  h.ticks(f, 2);
  t.after(() => h.ticks(f, 10));
  f.roll = 6; // the lock gives
  t.mock.method(core.Misc, "getRandom", () => f.roll);
  return f;
}
const click = (f) => f.connection.dispatch([{ type: "object_option", id: CLOSED, x: CHEST[0], y: CHEST[1], clickType: 1 }]);
const walk = (f, x, y) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0 }]);
const said = (f, text) => f.messages.filter((message) => message.text === text).map(({ tick }) => tick);
function untilTrying(f) {
  for (let i = 0; i < 15 && !said(f, TRYING).length; i++) h.tick(f);
  assert.equal(said(f, TRYING).length, 1);
  return said(f, TRYING)[0];
}
/** Everything the scene sends, in ticks from the attempt. */
function scene(f, from) {
  return {
    animations: f.animations.filter(({ id }) => id === TRY || id === TAKE).map(({ id, tick }) => [tick - from, id]),
    messages: f.messages.filter(({ text }) => /chest|letter/.test(text)).map(({ text, tick }) => [tick - from, text]),
    sounds: f.calls.filter(({ name, args }) => /^sendSound/.test(name) && [UNLOCKED, SHUT].includes(args[0])).map(({ args, tick }) => [tick - from, args[0]]),
    busy: f.calls.filter(({ name, args, tick }) => name === "sendVarbit" && args[0] === BUSY_VARBIT && tick >= from).map(({ args, tick }) => [tick - from, args[1]]),
    open: f.objects.filter(([, state]) => state === "open").map(([tick]) => tick - from),
  };
}
const SCENE = {
  animations: [[0, TRY], [4, TAKE]],
  messages: [[0, TRYING], [2, "You manage to unlock the chest."], [4, STOLEN]],
  sounds: [[2, UNLOCKED], [5, SHUT]],
  open: [4, 5],
};

// 427e2a86dee6450c859eca6217a36def ticks 4449-4458, 217b60fcdf4c450c8b336b8448cf4714 ticks 1042-1050.
test("a player who walks up tries the lock two ticks after the last step, and is busy until the chest closes", async (t) => {
  const f = actor(t, APPROACH);
  await click(f);
  const from = untilTrying(f);
  assert.equal(from - f.stepped, 2);
  h.ticks(f, 8);
  assert.deepEqual(scene(f, from), { ...SCENE, busy: [[0, 1], [6, 0]] });
  assert.deepEqual([letters(f), h.stage(f)], [1, STAGE_FOUND]);
});

// 186dbc795b4348d0b8364e314ba15890 ticks 2284-2290, d174517363d44f45a4cc72e23763a6b9 ticks 990-997.
test("a player already beside it tries the lock at once, busy from the next tick", async (t) => {
  const f = actor(t, BESIDE);
  await click(f);
  const clicked = f.tick;
  const from = untilTrying(f);
  assert.equal(from, clicked + 1, "the tick the click is handled");
  h.ticks(f, 8);
  assert.deepEqual(scene(f, from), { ...SCENE, busy: [[1, 1], [6, 0]] });
  assert.deepEqual([letters(f), h.stage(f)], [1, STAGE_FOUND]);
});

// 217b60fcdf4c450c8b336b8448cf4714: a second click at tick 1047 does nothing; the player walks at 1051.
test("the lock can hold: two ticks on the player is free again, and the next try opens it", async (t) => {
  // rsprox 242/920019 ticks 2277-2288 and 243/920669 ticks 1642-1652.
  const f = actor(t, BESIDE);
  f.roll = 1;
  await click(f);
  const from = untilTrying(f);
  h.ticks(f, 2);
  assert.equal(said(f, "You fail to picklock the chest.")[0], from + 2);
  assert.ok(f.calls.some(({ name, args, tick }) => /^sendSound/.test(name) && args[0] === LOCKED && tick === from + 2));
  assert.equal(f.player.getPacketSender().getVarbit(BUSY_VARBIT) || 0, 0);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.deepEqual([letters(f), h.stage(f)], [0, STAGE_SEARCH]);
  f.roll = 2;
  await click(f);
  h.ticks(f, 6);
  assert.deepEqual([letters(f), h.stage(f)], [1, STAGE_FOUND]);
});

test("clicks do nothing until the chest is closed again, and then the player walks", async (t) => {
  const f = actor(t, BESIDE);
  await click(f);
  untilTrying(f);
  for (let i = 0; i < 5; i++) {
    await walk(f, 1678, 3681);
    await click(f);
    h.tick(f);
    assert.deepEqual(where(f), { x: BESIDE[0], y: BESIDE[1] });
  }
  h.ticks(f, 2);
  assert.deepEqual([letters(f), said(f, TRYING).length], [1, 1]);
  await walk(f, 1678, 3681);
  h.ticks(f, 4);
  assert.notDeepEqual(where(f), { x: BESIDE[0], y: BESIDE[1] });
});

test("two clicks in one tick try the lock once", async (t) => {
  for (const at of [BESIDE, APPROACH]) {
    const f = actor(t, at);
    await click(f);
    await click(f);
    untilTrying(f);
    h.ticks(f, 9);
    assert.deepEqual([letters(f), said(f, TRYING).length, said(f, STOLEN).length], [1, 1, 1]);
  }
});

// Ours: no public recording shows a teleport tried while the player is held. Each packet here is one the client sends.
const ESCAPES = {
  "the Varrock Teleport spell": {
    items: ["LAW_RUNE", "AIR_RUNE", "AIR_RUNE", "AIR_RUNE", "FIRE_RUNE"],
    use: (f) => {
      const { widgetId } = core.CacheDefinitions.getSpellByName("Varrock Teleport");
      return f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1 }]);
    },
  },
  "a Varrock teleport tablet": { items: ["VARROCK_TELEPORT"], use: (f) => useItem(f, "VARROCK_TELEPORT", "Break") },
  "an Ectophial": { items: ["ECTOPHIAL"], use: (f) => useItem(f, "ECTOPHIAL", "Empty") },
};
function useItem(f, name, option) {
  const itemId = core.ItemIdentifiers[name];
  return f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: f.player.getInventory().getSlotForItemId(itemId), itemId, option }]);
}
/** A player beside the chest who can use `items`; carried() is how many of each are left. */
function equipped(t, items) {
  const f = actor(t, BESIDE);
  f.player.getSkillManager().setMaxLevels(core.Skill.MAGIC, MAGIC_LEVEL);
  f.player.getSkillManager().setCurrentLevel(core.Skill.MAGIC, MAGIC_LEVEL, false);
  for (const name of items) f.player.getInventory().add(new core.Item(core.ItemIdentifiers[name], 1), false);
  return { f, carried: () => items.map((name) => f.player.getInventory().getAmount(core.ItemIdentifiers[name])) };
}
const HERE = { x: BESIDE[0], y: BESIDE[1] };
for (const [what, { items, use }] of Object.entries(ESCAPES)) {
  test(`${what} is refused and not used up while the player is held, and works once the chest has closed`, async (t) => {
    for (let handled = 1; handled < CLOSES; handled++) {
      const { f, carried } = equipped(t, items);
      const before = carried();
      await click(f);
      const from = untilTrying(f);
      h.ticks(f, handled - 1);
      await use(f);
      h.ticks(f, CLOSES - (handled - 1));
      assert.deepEqual(scene(f, from), { ...SCENE, busy: [[1, 1], [CLOSES, 0]] }, `${handled}`);
      assert.deepEqual([carried(), where(f), letters(f), h.stage(f)], [before, HERE, 1, STAGE_FOUND], `${handled}`);
      await use(f);
      h.ticks(f, 8);
      assert.notDeepEqual(where(f), HERE, "free again: the same packet teleports");
    }
  });

  test(`${what} used in the chest click's own tick goes first: no letter, and the player ends free`, async (t) => {
    const { f } = equipped(t, items);
    await click(f);
    await use(f);
    h.ticks(f, 12);
    assert.notDeepEqual(where(f), HERE);
    assert.deepEqual([letters(f), h.stage(f), said(f, STOLEN)], [0, STAGE_SEARCH, []]);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(f.player.getPacketSender().getVarbit(BUSY_VARBIT), 0);
  });
}

const LEAVE = {
  "a teleport the player does not cast": (f) => core.TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), core.TeleportType.NORMAL, false),
  "being moved": (f) => f.player.moveTo(new core.Location(1672, 3679, 0)),
  "a death": (f) => f.player.setHitpoints(0),
};
for (const [how, leave] of Object.entries(LEAVE)) {
  test(`${how} before the letter is taken leaves it in the chest, and the player free`, async (t) => {
    // A teleport takes three ticks to go: started later, the player is still there as the letter is taken.
    for (const ticks of how === "a teleport the player does not cast" ? [0] : [0, 1, 2, 3]) {
      const f = actor(t, BESIDE);
      await click(f);
      untilTrying(f);
      h.ticks(f, ticks);
      leave(f);
      h.ticks(f, 9);
      assert.deepEqual([letters(f), h.stage(f), said(f, STOLEN)], [0, STAGE_SEARCH, []], `${ticks}`);
      assert.equal(chestAt(OPEN), null);
      assert.equal(f.player.getPacketSender().getVarbit(BUSY_VARBIT), 0);
      if (how === "being moved") assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    }
  });
}

test("a walk away during the arrive delay's walk-up, or leaving in the delay itself, tries nothing", async (t) => {
  const f = actor(t, APPROACH);
  await click(f);
  h.tick(f);
  await walk(f, 1676, 3681);
  h.ticks(f, 8);
  assert.deepEqual(said(f, TRYING), []);
  const g = actor(t, APPROACH);
  await click(g);
  for (let i = 0; i < 10 && !(g.stepped === g.tick - 1 && where(g).x === BESIDE[0] && where(g).y === BESIDE[1]); i++) h.tick(g);
  g.player.moveTo(new core.Location(1672, 3679, 0));
  h.ticks(g, 8);
  assert.deepEqual(said(g, TRYING), []);
});

test("cancelling the player's tasks part-way holds nobody", async (t) => {
  const f = actor(t, BESIDE);
  await click(f);
  untilTrying(f);
  core.TaskManager.cancelTasks(f.player);
  core.TaskManager.cancelTasks(f.player.getIndex());
  h.ticks(f, 8);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.player.getPacketSender().getVarbit(BUSY_VARBIT), 0);
  assert.equal(letters(f), 1);
});

test("a logout part-way runs nothing more", async (t) => {
  const f = actor(t, BESIDE);
  await click(f);
  untilTrying(f);
  f.player.setRegistered(false);
  h.ticks(f, 8);
  assert.deepEqual([letters(f), h.stage(f), said(f, STOLEN)], [0, STAGE_SEARCH, []]);
});

test("two players a tick apart both get their letter, and the map's chest is back after", async (t) => {
  const f = actor(t, BESIDE);
  const other = actor(t, [1682, 3677, 1]);
  f.others = [other];
  await click(f);
  h.tick(f);
  await click(other);
  h.ticks(f, 12);
  assert.deepEqual([letters(f), letters(other)], [1, 1]);
  assert.ok(chestAt(CLOSED));
  assert.equal(chestAt(OPEN), null);
});
