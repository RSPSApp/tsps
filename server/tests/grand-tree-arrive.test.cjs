// Run after `yarn build`: node --test tests/grand-tree-arrive.test.cjs
//
// The Grand Tree's locs answer after live's arrive delay: public rsprox.com recordings of the whole quest on normal
// worlds (docs/quests/grand-tree/README.md, "Arriving at the locs"). Real packets, every plugin, the real cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const KEY = "grand_tree";
const MAGIC_LEVEL = 25;
const LUMBRIDGE = [3222, 3218, 0];
let core;

before(async () => {
  h.key = KEY;
  await h.setup([[2476, 3465], [2482, 3463], [2486, 3465], [2464, 9897], [2491, 9864]], { definitions: true });
  core = h.core;
  // The server's order (Player.process): the player steps, then looks for an arrival. The harness looks first.
  h.tick = (f) => {
    f.tick++;
    core.World.processCycle++;
    core.TaskManager.process();
    f.connection.processTurnPackets();
    const was = String(at(f));
    f.player.getMovementQueue().process();
    if (String(at(f)) !== was) f.stepped = f.tick;
    core.TaskManager.processWalkTo(f.player.getIndex());
    AreaManager.process(f.player);
    f.player.getSession().flushClient(core.World.processCycle);
    f.player.resetUpdating();
  };
});
after(h.teardown);

const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const object = (id, [x, y, z]) => core.MapObjects.get(id, new core.Location(x, y, z), null);
const click = (f, id, [x, y], clickType) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
const reaches = (f, id) => f.animations.filter((a) => a.id === id).map((a) => a.tick);

function actor(t, tile, stage, items = []) {
  const f = h.actor(t, { at: tile, done: [] });
  h.quest(KEY).setStage(f.player, stage);
  for (const id of items) f.player.getInventory().add(new core.Item(core.ItemIdentifiers[id], 1), false);
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  h.ticks(f, 2);
  t.after(() => h.ticks(f, 8)); // the chest shuts again
  f.stepped = 0;
  return f;
}

const CUPBOARD = { shut: 2434, open: 2435, tile: [2476, 3465, 1], reach: 538, beside: [2476, 3464, 1], away: [2475, 3462, 1] };
/** The cupboard as the map has it. */
function shut(t) {
  const back = () => {
    const open = object(CUPBOARD.open, CUPBOARD.tile);
    if (!open) return;
    core.ObjectManager.deregister(open, true);
    core.ObjectManager.register(new core.GameObject(CUPBOARD.shut, new core.Location(...CUPBOARD.tile), 10, 1, null), true);
  };
  back();
  t.after(back);
}
const opened = (f, limit = 12) => {
  for (let i = 0; i < limit && !object(CUPBOARD.open, CUPBOARD.tile); i++) h.tick(f);
  assert.ok(object(CUPBOARD.open, CUPBOARD.tile), "the cupboard opens");
  return f.tick;
};

// 6f2576e1 ticks 11114-11117, 3c2b27ed 6613-6616, e8be9229 1902-1905.
test("Glough's cupboard: a player who walks up reaches two ticks after the last step, and it opens a tick later", async (t) => {
  shut(t);
  const f = actor(t, CUPBOARD.away, 60);
  await click(f, CUPBOARD.shut, CUPBOARD.tile, 1);
  const open = opened(f);
  assert.deepEqual([reaches(f, CUPBOARD.reach), open], [[f.stepped + 2], f.stepped + 3]);
});

test("Glough's cupboard: a player already beside it reaches at once", async (t) => {
  shut(t);
  const f = actor(t, CUPBOARD.beside, 60);
  await click(f, CUPBOARD.shut, CUPBOARD.tile, 1);
  const from = f.tick + 1;
  assert.deepEqual([opened(f), reaches(f, CUPBOARD.reach)], [from + 1, [from]]);
});

const CHEST = { shut: 2436, open: 2437, tile: [2482, 3462, 1], reach: 536, beside: [2482, 3463, 1], away: [2478, 3463, 1] };
const chestActor = (t, tile, extra = []) => actor(t, tile, 100, ["GLOUGHS_KEY", ...extra]);
const scroll = (f, limit = 14) => {
  for (let i = 0; i < limit && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f)?.text, "You have found a scroll!");
  assert.ok(object(CHEST.open, CHEST.tile), "the chest shows open");
  return f.tick;
};
const useKey = (f) => {
  const itemId = core.ItemIdentifiers.GLOUGHS_KEY;
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  return f.connection.dispatch([{ type: "item_on_object", objectId: CHEST.shut, x: CHEST.tile[0], y: CHEST.tile[1], itemId, slot, widgetId: 149 << 16 }]);
};
const OPENS = { "the key used on it": useKey, "Open": (f) => click(f, CHEST.shut, CHEST.tile, 1) };
for (const [how, open] of Object.entries(OPENS)) {
  // The key: 3c2b27ed ticks 7411-7421, 9fc75a7e 4120-4130.
  test(`Glough's chest (${how}): a player who walks up reaches two ticks after the last step, the scroll a tick later`, async (t) => {
    const f = chestActor(t, CHEST.away);
    await open(f);
    const got = scroll(f);
    assert.deepEqual([reaches(f, CHEST.reach), got], [[f.stepped + 2], f.stepped + 3]);
    h.ticks(f, 4);
    assert.ok(object(CHEST.shut, CHEST.tile), "it closes four ticks later");
  });

  // The key: e8be9229 ticks 2687-2693, 84756ca9 4171-4176.
  test(`Glough's chest (${how}): a player already beside it reaches at once`, async (t) => {
    const f = chestActor(t, CHEST.beside);
    await open(f);
    const from = f.tick + 1;
    assert.deepEqual([scroll(f), reaches(f, CHEST.reach)], [from + 1, [from]]);
    h.ticks(f, 4);
  });
}

const ROOT = { id: 1986, tile: [2465, 9891, 0], reach: 827, beside: [2464, 9893, 0], away: [2462, 9895, 0] };
const NOTHING = "You search the root but don't find anything.";
const rootActor = (t, tile, holds = "2481,9904") => {
  const f = actor(t, tile, 150);
  f.player.setAttribute("grand-tree:daconia-root", holds);
  return f;
};
const search = (f) => click(f, ROOT.id, ROOT.tile, 1);
const nothing = (f) => f.messages.filter((m) => m.text === NOTHING).map((m) => m.tick);

// e8be9229 ticks 3407-3410, 3412-3418, 3424-3432, 3438-3441, 3443-3448, 3450-3455; found: 3462-3469.
test("a root: a player who walks up reaches two ticks after the last step and has the answer a tick later", async (t) => {
  const f = rootActor(t, ROOT.away);
  await search(f);
  h.ticks(f, 10);
  assert.deepEqual([reaches(f, ROOT.reach), nothing(f)], [[f.stepped + 2], [f.stepped + 3]]);
  const g = rootActor(t, ROOT.away, "2465,9891");
  await search(g);
  for (let i = 0; i < 12 && !h.shown(g); i++) h.tick(g);
  assert.deepEqual([h.shown(g)?.text, g.tick], ["You've found a Daconia rock!", g.stepped + 3]);
});

// e8be9229 ticks 3418-3420, 3456-3457.
test("a root: a player already beside it reaches at once", async (t) => {
  const f = rootActor(t, ROOT.beside);
  await search(f);
  const from = f.tick + 1;
  h.ticks(f, 5);
  assert.deepEqual([reaches(f, ROOT.reach), nothing(f)], [[from], [from + 1]]);
});

// 3c2b27ed ticks 7605-7606 and 7633-7635, 84756ca9 4514-4515 and 4535-4537: no arrive delay here.
test("a pillar takes its twig on the tick after the last step", async (t) => {
  const f = actor(t, [2487, 3465, 2], 120, ["TWIGS"]);
  const itemId = core.ItemIdentifiers.TWIGS;
  await f.connection.dispatch([{ type: "item_on_object", objectId: 2440, x: 2485, y: 3467, itemId,
    slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16 }]);
  h.ticks(f, 8);
  assert.deepEqual(reaches(f, 832), [f.stepped + 1]);
});

/** Each loc from a few tiles away: the click, its reach, and what it gave. */
const LOCS = {
  "Glough's cupboard": { ...CUPBOARD, stage: 60, items: [], use: (f) => click(f, CUPBOARD.shut, CUPBOARD.tile, 1),
    gave: () => (object(CUPBOARD.open, CUPBOARD.tile) ? 1 : 0) },
  "Glough's chest": { ...CHEST, stage: 100, items: ["GLOUGHS_KEY"], use: useKey,
    gave: (f) => f.player.getInventory().getAmount(core.ItemIdentifiers.INVASION_PLANS) },
  "a root": { ...ROOT, stage: 150, items: [], use: search, gave: (f) => nothing(f).length },
};
/** On the tick of the last step; the reach is two ticks on. */
async function arriving(t, loc, items = []) {
  if (loc.shut === CUPBOARD.shut) shut(t);
  const f = actor(t, loc.away, loc.stage, [...loc.items, ...items]);
  f.player.setAttribute("grand-tree:daconia-root", "2481,9904");
  f.player.getSkillManager().setMaxLevels(core.Skill.MAGIC, MAGIC_LEVEL);
  f.player.getSkillManager().setCurrentLevel(core.Skill.MAGIC, MAGIC_LEVEL, false);
  await loc.use(f);
  for (let i = 0; i < 10 && !(f.stepped && f.stepped < f.tick); i++) h.tick(f);
  assert.equal(f.tick, f.stepped + 1, "the delay's tick");
  return f;
}
const SPELL_RUNES = ["LAW_RUNE", "AIR_RUNE", "AIR_RUNE", "AIR_RUNE", "FIRE_RUNE"];
const castVarrock = (f) => {
  const { widgetId } = core.CacheDefinitions.getSpellByName("Varrock Teleport");
  return f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1 }]);
};
const useItem = (f, name, option) => {
  const itemId = core.ItemIdentifiers[name];
  return f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: f.player.getInventory().getSlotForItemId(itemId), itemId, option }]);
};
const LEAVE = {
  "being moved": [[], (f) => f.player.moveTo(new core.Location(...LUMBRIDGE))],
  "a death": [[], (f) => f.player.setHitpoints(0)],
  "a logout": [[], (f) => {
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    f.player.setRegistered(false);
    core.TaskManager.cancelTasks(f.player.getIndex());
  }],
};
const CLICKS = {
  "a Varrock teleport tablet": [["VARROCK_TELEPORT"], (f) => useItem(f, "VARROCK_TELEPORT", "Break")],
  "an Ectophial": [["ECTOPHIAL"], (f) => useItem(f, "ECTOPHIAL", "Empty")],
  "a step away": [[], (f) => f.connection.dispatch([{ type: "move", worldX: at(f)[0] - 2, worldY: at(f)[1], modifierFlags: 0 }])],
};
for (const [name, loc] of Object.entries(LOCS)) {
  for (const [how, [items, leave]] of Object.entries(LEAVE)) {
    test(`${how} in ${name}'s delay leaves it untouched`, async (t) => {
      const f = await arriving(t, loc, items);
      leave(f);
      for (let i = 0; i < 6; i++) h.tick(f);
      assert.deepEqual([reaches(f, loc.reach), loc.gave(f)], [[], 0]);
    });
  }
  for (const [how, [items, use]] of Object.entries(CLICKS)) {
    test(`${how} in ${name}'s delay is ignored`, async (t) => {
      const f = await arriving(t, loc, items);
      const carried = f.player.getInventory().getAmount(core.ItemIdentifiers[items[0]] ?? -1);
      const there = at(f);
      await use(f);
      h.ticks(f, 4);
      assert.deepEqual([reaches(f, loc.reach), loc.gave(f), at(f)], [[f.stepped + 2], 1, there]);
      assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers[items[0]] ?? -1), carried);
    });
  }
  // A spell is no world click: it is cast, and the reach already made still gives what it gives.
  test(`the Varrock Teleport spell in ${name}'s delay takes nothing from the reach`, async (t) => {
    const f = await arriving(t, loc, SPELL_RUNES);
    await castVarrock(f);
    h.ticks(f, 8);
    assert.deepEqual([reaches(f, loc.reach), loc.gave(f)], [[f.stepped + 2], 1]);
    assert.equal(at(f)[2], 0, "and the teleport goes");
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  });
  test(`${name}: a second click, on the same tick or in the delay, is not a second reach`, async (t) => {
    if (loc.shut === CUPBOARD.shut) shut(t);
    const f = actor(t, loc.beside, loc.stage, loc.items);
    f.player.setAttribute("grand-tree:daconia-root", "2481,9904");
    await loc.use(f);
    await loc.use(f);
    h.ticks(f, 5);
    assert.deepEqual([reaches(f, loc.reach).length, loc.gave(f)], [1, 1]);
    if (loc.shut) h.ticks(f, 4);
    const g = await arriving(t, loc);
    await loc.use(g);
    h.ticks(g, 5);
    assert.deepEqual([reaches(g, loc.reach).length, loc.gave(g)], [1, 1]);
  });
}

test("a player moved between the reach and the answer gets neither the scroll nor the root's rock", async (t) => {
  for (const loc of [LOCS["Glough's chest"], LOCS["a root"]]) {
    const f = await arriving(t, loc);
    f.player.setAttribute("grand-tree:daconia-root", "2465,9891");
    h.tick(f);
    assert.equal(reaches(f, loc.reach).length, 1);
    f.player.moveTo(new core.Location(...LUMBRIDGE));
    h.ticks(f, 5);
    assert.deepEqual([h.shown(f), loc.gave(f), h.quest(KEY).getStage(f.player)], [null, 0, loc.stage]);
  }
});

const TRAPDOOR = { id: 2444, tile: [2487, 3464, 2], reach: 827, beside: [2487, 3465, 2], away: [2488, 3466, 2] };
const down = (f) => click(f, TRAPDOOR.id, TRAPDOOR.tile, 1);
const inCopy = (f) => Boolean(f.player.getPrivateArea());

// 3c2b27ed ticks 7638-7640, 9fc75a7e 4363-4366, 6f2576e1 12206-12209.
test("Glough's trapdoor: a player who walks up reaches two ticks after the last step, one beside it at once", async (t) => {
  const f = actor(t, TRAPDOOR.away, 130);
  await down(f);
  h.ticks(f, 8);
  assert.deepEqual([reaches(f, TRAPDOOR.reach), inCopy(f)], [[f.stepped + 2], true]);
  const g = actor(t, TRAPDOOR.beside, 130);
  await down(g);
  const from = g.tick + 1;
  await down(g);
  h.ticks(g, 6);
  assert.deepEqual([reaches(g, TRAPDOOR.reach), inCopy(g)], [[from], true]);
});

for (const [how, [, leave]] of Object.entries(LEAVE)) {
  test(`${how} in the trapdoor's delay starts no scene`, async (t) => {
    const f = actor(t, TRAPDOOR.away, 130);
    await down(f);
    for (let i = 0; i < 10 && !(f.stepped && f.stepped < f.tick); i++) h.tick(f);
    leave(f);
    h.ticks(f, 8);
    assert.deepEqual([reaches(f, TRAPDOOR.reach), inCopy(f), f.player.getMovementQueue().isMovementBlocked()], [[], false, false]);
  });
}
