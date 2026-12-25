// Run after `yarn build`: node --test tests/temple-of-the-eye-full-inventory.test.cjs
//
// Temple of the Eye's Rift tutorial with a full inventory. Real clicks (Work-at on the workbench in the tutorial's own copy
// of the temple, Craft-rune on the map's altars) with every plugin loaded.
//   The same workbench in Guardians of the Rift (rsprox 566, t761 and t1006, and 1840, t455 and t546; both rev 227, Leagues V):
//   it stops on a full inventory with the mesbox "Your inventory is too full to hold any more essence." and sound 2277.
//   566 t1259-1261: with one fragment and no free slot the last essence is made, in the fragment's slot.
//   Wiki, Rune pouch: with Rune-picking on, crafted runes go into a pouch that holds them and has room.
// Ours: an altar without room for all it gives refuses; a death ends the work.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
const priorBots = process.env.DISABLE_PLAYER_BOTS;
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("temple-of-the-eye-full-inventory");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const Runtime = require("../plugins/quests/QuestRuntime");

const TUTORIAL = "temple-of-the-eye:tutorial";
const FULL = "Not enough space in your inventory.";
const TALISMAN = I.PORTAL_TALISMAN_WATER_;
const WORKBENCH = { id: 43754, x: 2459, y: 5710 };
const REMAINS = { ids: [43717, 43718, 43719, 43720], near: [2450, 5715] };
const ALTARS = { mind: { id: 34761, near: [2786, 4841] }, water: { id: 34762, near: [2716, 4836] } };
let core, quest, started = false, next = 2300;

before(async () => {
  process.env.DISABLE_PLAYER_BOTS = "1";
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3615, 9500);
  for (const altar of Object.values(ALTARS)) {
    const [x, y] = altar.near;
    core.RegionManager.loadMapFiles(x, y);
    for (let dx = -12; dx <= 12 && !altar.at; dx++) {
      for (let dy = -12; dy <= 12 && !altar.at; dy++) {
        const object = core.MapObjects.get(altar.id, new core.Location(x + dx, y + dy, 0), null);
        if (object) altar.at = [object.getLocation().getX(), object.getLocation().getY()];
      }
    }
    assert.ok(altar.at, `altar ${altar.id} is on the map`);
  }
  started = true;
  PM.emitServerStartup({});
  quest = Runtime.getRegisteredQuests().find(({ key }) => key === "temple_of_the_eye");
});
after(() => {
  try { if (started) PM.emitServerShutdown({}); }
  finally {
    if (priorBots === undefined) delete process.env.DISABLE_PLAYER_BOTS;
    else process.env.DISABLE_PLAYER_BOTS = priorBots;
  }
});

/** The nearest of the rocks in the tutorial's own copy of the temple. */
function rock(area) {
  const [x, y] = REMAINS.near;
  for (let range = 0; range <= 8; range++) {
    for (let dx = -range; dx <= range; dx++) {
      for (let dy = -range; dy <= range; dy++) {
        const found = area.getTemplateObjects(area.sourceTile(x + dx, y + dy, 0)).find((object) => REMAINS.ids.includes(object.getId()));
        if (found) return { id: found.getId(), x: found.getLocation().getX(), y: found.getLocation().getY() };
      }
    }
  }
  assert.fail("no rock near the start");
}

/**
 * A player at `progress` of the tutorial: at the workbench or a rock of their own copy of the temple, or beside an altar.
 * With `minigame` the quest is done, and the workbench is the one in the temple itself.
 */
function actor(t, { progress, altar = null, mining = false, minigame = false, items }) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("toteroom" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(3613, 9496, 0));
  const c = new ClientConnection(channel);
  c.player = p;
  const messages = [], boxes = [], sounds = [];
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendMessage", (text) => { messages.push(text); return sender; });
  for (const [method, seen] of [["sendSound", sounds], ["sendString", boxes]]) {
    const real = sender[method].bind(sender);
    t.mock.method(sender, method, (...args) => { seen.push(args); return real(...args); });
  }
  if (minigame) {
    quest.setStage(p, 130);
    assert.equal(quest.isComplete(p), true);
  } else {
    quest.setStage(p, 115);
    p.setAttribute("temple-of-the-eye:stage-schema", 2);
    p.setAttribute(TUTORIAL, progress);
  }
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  let object = null;
  if (altar) {
    const { id, at } = ALTARS[altar];
    object = { id, x: at[0], y: at[1] };
  } else if (minigame) {
    object = { id: WORKBENCH.id, x: 3611, y: 9486 };
  } else {
    PM.emitPlayerLogin({ player: p, username: p.getUsername() });
    const area = p.getPrivateArea();
    assert.equal(area?.getName(), "Temple of the Eye (tutorial)");
    const at = area.sourceTile(WORKBENCH.x, WORKBENCH.y, 0);
    object = mining ? rock(area) : { id: WORKBENCH.id, x: at.getX(), y: at.getY() };
  }
  p.setLocation(new core.Location(object.x - 1, object.y, 0));
  p.needsPlacement = false; // as the world's next turn leaves it
  for (const [id, amount] of items) p.getInventory().add(new core.Item(id, amount), false);
  assert.equal(p.getInventory().getFreeSlots(), 28 - p.getInventory().getValidItems().length);
  return {
    p, c, messages, boxes, sounds, object, has: (id) => p.getInventory().getAmount(id),
    progress: () => p.getAttribute(TUTORIAL), free: () => p.getInventory().getFreeSlots(),
    xp: () => p.getSkillManager().skills.experience[core.Skill.RUNECRAFTING.getIndex()],
  };
}
async function click(f, action, ticks = 10) {
  assert.equal(f.p.busy(), false, "nothing open keeps the click back");
  await f.c.dispatch([{ type: "object_option", ...f.object, action }]);
  f.c.processTurnPackets();
  for (let i = 0; i < ticks; i++) {
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.getMovementQueue().process();
    core.TaskManager.process();
  }
}
const tooFull = (f) => f.boxes.some((args) => args.some((arg) => /^Your inventory is too full to hold any more essence\.$/.test(String(arg))));

test("the workbench stops at a full inventory and keeps the fragments it has no room for", async (t) => {
  const f = actor(t, { progress: 25, items: [[I.GUARDIAN_FRAGMENTS, 5], [I.BRONZE_DAGGER, 25]] });
  await click(f, "Work-at");
  assert.deepEqual([f.has(I.GUARDIAN_ESSENCE), f.has(I.GUARDIAN_FRAGMENTS), f.progress()], [2, 3, 25]);
  assert.ok(tooFull(f), JSON.stringify(f.boxes));
  assert.deepEqual(f.sounds.filter(([id]) => id === 2277).length, 1);
  assert.ok(!f.messages.includes("You couldn't hold all those items."));
  // Full before the first: nothing starts.
  f.sounds.length = 0;
  await click(f, "Work-at");
  assert.deepEqual([f.has(I.GUARDIAN_ESSENCE), f.has(I.GUARDIAN_FRAGMENTS)], [2, 3]);
  assert.deepEqual(f.sounds.map(([id]) => id), [2277]);
  // With room for the rest it goes on where it stopped, and the tutorial with it.
  f.p.getInventory().delete(I.BRONZE_DAGGER, 3);
  await click(f, "Work-at");
  assert.deepEqual([f.has(I.GUARDIAN_ESSENCE), f.has(I.GUARDIAN_FRAGMENTS), f.progress()], [5, 0, 30]);
});

test("the last fragment leaves its own slot to the essence, at the tutorial's workbench and the minigame's", async (t) => {
  for (const minigame of [false, true]) {
    for (const [fragments, daggers] of [[5, 23], [1, 27]]) {
      const why = `${minigame ? "minigame" : "tutorial"}, ${fragments} fragments, ${27 - daggers} free`;
      const f = actor(t, { progress: 25, minigame, items: [[I.GUARDIAN_FRAGMENTS, fragments], [I.BRONZE_DAGGER, daggers]] });
      assert.equal(f.free(), 27 - daggers, why);
      await click(f, "Work-at");
      assert.deepEqual([f.has(I.GUARDIAN_ESSENCE), f.has(I.GUARDIAN_FRAGMENTS), f.free()], [fragments, 0, 0], why);
      assert.equal(tooFull(f), false, why);
      assert.ok(f.messages.includes("You have no more guardian fragments to combine."), why);
      if (!minigame) assert.equal(f.progress(), 30, why);
    }
    // One slot fewer: the last two fragments stay.
    const f = actor(t, { progress: 25, minigame, items: [[I.GUARDIAN_FRAGMENTS, 5], [I.BRONZE_DAGGER, 24]] });
    await click(f, "Work-at");
    assert.deepEqual([f.has(I.GUARDIAN_ESSENCE), f.has(I.GUARDIAN_FRAGMENTS), tooFull(f)], [3, 2, true], `${minigame}`);
  }
});

test("a death at the rock ends the work", async (t) => {
  const f = actor(t, { progress: 25, mining: true, items: [[I.BRONZE_PICKAXE, 1]] });
  t.mock.method(Math, "random", () => 0); // one fragment at a time
  const mined = () => f.has(I.GUARDIAN_FRAGMENTS);
  /** Ticks until the next fragment. */
  const next = () => {
    const from = mined();
    for (let ticks = 1; ticks <= 60; ticks++) {
      core.TaskManager.process();
      if (mined() > from) return ticks;
    }
    return assert.fail("no fragment in 60 ticks");
  };
  await click(f, "Mine", 1);
  next();
  const interval = next();
  assert.equal(mined(), 2);
  for (let i = 0; i < interval - 1; i++) core.TaskManager.process();
  f.p.setHitpoints(0);
  assert.equal(f.p.isDyingReturn(), true);
  for (let i = 0; i < 2; i++) core.TaskManager.process();
  assert.equal(mined(), 2);
});

test("a death at the workbench ends the work", async (t) => {
  const f = actor(t, { progress: 25, items: [[I.GUARDIAN_FRAGMENTS, 5]] });
  await click(f, "Work-at", 3);
  const made = f.has(I.GUARDIAN_ESSENCE);
  assert.ok(made > 0 && made < 5, `${made} made`);
  f.p.setHitpoints(0);
  assert.equal(f.p.isDyingReturn(), true);
  for (let i = 0; i < 2; i++) core.TaskManager.process();
  assert.deepEqual([f.has(I.GUARDIAN_ESSENCE), f.has(I.GUARDIAN_FRAGMENTS)], [made, 5 - made]);
});

/** altar, the tutorial's step before and after, the runes, the stone, the charged cell, the talisman found. */
const CRAFTS = [
  ["mind", 30, 35, I.MIND_RUNE, I.CATALYTIC_GUARDIAN_STONE, I.WEAK_CELL, 0],
  ["water", 45, 50, I.WATER_RUNE, I.ELEMENTAL_GUARDIAN_STONE, I.MEDIUM_CELL, 1],
  ["water", 60, 65, I.WATER_RUNE, I.ELEMENTAL_GUARDIAN_STONE, I.MEDIUM_CELL, 0],
];
for (const [altar, from, to, rune, stone, cell, talisman] of CRAFTS) {
  test(`the ${altar} altar at step ${from} refuses without room for all it gives, with nothing spent`, async (t) => {
    // The one essence frees one slot; the runes and the stone need one each, and a talisman one more.
    const f = actor(t, { progress: from, altar, items: [[I.GUARDIAN_ESSENCE, 1], [I.UNCHARGED_CELL, 1], [I.BRONZE_DAGGER, 26]] });
    const held = () => [I.GUARDIAN_ESSENCE, I.UNCHARGED_CELL, stone, cell, TALISMAN].map(f.has);
    const before = f.xp();
    for (let room = 0; room < 1 + talisman; room++) {
      f.messages.length = 0;
      await click(f, "Craft-rune");
      assert.deepEqual([...held(), f.has(rune), f.progress()], [1, 1, 0, 0, 0, 0, from], `${room} free`);
      assert.deepEqual([f.messages, f.xp()], [[FULL], before]);
      f.p.getInventory().delete(I.BRONZE_DAGGER, 1);
    }
    await click(f, "Craft-rune");
    assert.deepEqual([...held(), f.has(rune) > 0, f.progress(), f.free()], [0, 0, 1, 1, talisman, true, to, 0]);
    assert.ok(f.xp() > before);
  });
}

test("a full inventory that holds the runes or the stones takes the rest", async (t) => {
  for (const held of [I.MIND_RUNE, I.CATALYTIC_GUARDIAN_STONE]) {
    const f = actor(t, { progress: 30, altar: "mind", items: [[I.GUARDIAN_ESSENCE, 1], [held, 3], [I.BRONZE_DAGGER, 26]] });
    const runes = f.has(I.MIND_RUNE), stones = f.has(I.CATALYTIC_GUARDIAN_STONE);
    await click(f, "Craft-rune");
    assert.ok(f.has(I.MIND_RUNE) > runes);
    assert.deepEqual([f.has(I.CATALYTIC_GUARDIAN_STONE), f.has(I.GUARDIAN_ESSENCE), f.progress()], [stones + 1, 0, 35]);
  }
});

test("charged cells don't stack: one already held leaves no room, and of two uncharged cells the second stays", async (t) => {
  for (const [uncharged, weak] of [[1, 1], [2, 0]]) {
    // The runes are held. One essence and the last uncharged cell leave a slot each, for the stone and the charged cell.
    const f = actor(t, { progress: 30, altar: "mind", items: [[I.GUARDIAN_ESSENCE, 1], [I.MIND_RUNE, 9], [I.UNCHARGED_CELL, uncharged], ...(weak ? [[I.WEAK_CELL, 1]] : []), [I.BRONZE_DAGGER, 25 - weak]] });
    const held = () => [I.GUARDIAN_ESSENCE, I.UNCHARGED_CELL, I.WEAK_CELL, I.CATALYTIC_GUARDIAN_STONE].map(f.has);
    assert.equal(f.free(), 0);
    await click(f, "Craft-rune");
    if (uncharged === 2) { // nothing leaves the uncharged cells' slot
      assert.deepEqual([held(), f.messages], [[1, 2, 0, 0], [FULL]]);
      f.p.getInventory().delete(I.BRONZE_DAGGER, 1);
      await click(f, "Craft-rune");
    }
    assert.deepEqual([held(), f.free(), f.progress()], [[0, uncharged - 1, weak + 1, 1], 0, 35]);
  }
});

test("a stack at its limit refuses the craft, with nothing spent", async (t) => {
  const MAX = 2147483647;
  for (const [altar, from, to, rune, stone] of CRAFTS) {
    for (const id of [rune, stone]) {
      // Five essence give at least five runes, and five stones.
      const f = actor(t, { progress: from, altar, items: [[I.GUARDIAN_ESSENCE, 5], [id, MAX - 4]] });
      await click(f, "Craft-rune");
      assert.deepEqual([f.has(I.GUARDIAN_ESSENCE), f.has(id), f.progress(), f.messages], [5, MAX - 4, from, [FULL]], `${altar} ${id}`);
      f.p.getInventory().delete(id, 200);
      await click(f, "Craft-rune");
      assert.deepEqual([f.has(I.GUARDIAN_ESSENCE), f.progress()], [0, to], `${altar} ${id}`);
      assert.ok(f.has(id) >= MAX - 204 + 5, `${altar} ${id}`);
    }
  }
});

test("with Rune-picking on the runes go into a pouch that holds them, and need no slot", async (t) => {
  const Pouch = require("../plugins/items/runepouch/Common.RunePouch");
  for (const [altar, from, to, rune, stone, , talisman] of CRAFTS) {
    // [picking on, what the pouch holds, free slots besides the essence's and the talisman's, where the runes go]
    for (const [on, held, free, goes] of [
      [true, 100, 0, "pouch"], [true, 100, 1, "pouch"], [false, 100, 0, null], [false, 100, 1, "inventory"],
      [true, 0, 0, null], [true, 0, 1, "inventory"], [true, Pouch.MAX_AMOUNT, 0, null],
    ]) {
      const why = `${altar} at ${from}, picking ${on}, ${held} held, ${free} free`;
      const f = actor(t, { progress: from, altar, items: [[I.GUARDIAN_ESSENCE, 1], [I.RUNE_POUCH, 1], [I.BRONZE_DAGGER, 26 - free - talisman]] });
      f.p.setAttribute(Pouch.RUNES_ATTRIBUTE, [held ? [rune, held] : null, null, null]);
      f.p.getPacketSender().sendVarbit(Pouch.varbit("take_runes_toggle"), on ? 1 : 0);
      f.messages.length = 0;
      await click(f, "Craft-rune");
      const pouched = Pouch.amountOf(f.p, rune) - held;
      assert.deepEqual(
        [pouched > 0, f.has(rune) > 0, f.has(stone), f.has(TALISMAN), f.has(I.GUARDIAN_ESSENCE), f.progress(), f.messages.includes(FULL)],
        goes ? [goes === "pouch", goes === "inventory", 1, talisman, 0, to, false] : [false, false, 0, 0, 1, from, true], why);
    }
  }
});

test("a round's five essence make room for everything in a full inventory", async (t) => {
  const f = actor(t, { progress: 45, altar: "water", items: [[I.GUARDIAN_ESSENCE, 5], [I.UNCHARGED_CELL, 1], [I.BRONZE_DAGGER, 22]] });
  await click(f, "Craft-rune");
  assert.deepEqual([I.ELEMENTAL_GUARDIAN_STONE, I.MEDIUM_CELL, TALISMAN].map(f.has), [5, 1, 1]);
  assert.equal(f.progress(), 50);
});
