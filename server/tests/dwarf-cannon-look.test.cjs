// Run after `yarn build`: node --test tests/dwarf-cannon-look.test.cjs
//
// Captain Lawgof looks at the repaired cannon (rsprox.com a1f3b1aef1b04ca39ea2dc302b13ceec t2986-2999,
// 835c79e45b2b4b4780a9079678645039 t5506-5521, 59a6ff70e49b49f29d121f34b536292e t3150-3172): with "That's
// fantastic, well done!" he walks at the cannon (2563, 3461), stopping where it is in the way; the line's continue
// closes the chat, and "Well I don't believe it..." opens 3 ticks later. Real packets, plugins and map. Every tick is
// World.process: the tasks, then Lawgof's own turn, then the players', where their clicks are acted on.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const KEY = "dwarf_cannon";
const PRAISE = "That's fantastic, well done!";
const VERDICT = "Well I don't believe it";
const FIXED = 8;
const SPAWN = [2567, 3460];
const WANDER = 5; // the spawn loader's default, which his spawn has
const NPC_INFO = 21;
const TABLET = 8007; // Varrock teleport
/** The client's walk directions, as steps east and north. */
const STEPS = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
let core;
let N;
before(async () => {
  h.key = KEY;
  await h.setup([SPAWN, [3222, 3218], [3213, 3424], [3659, 3522]]);
  core = h.core;
  N = core.NpcIdentifiers;
  h.tick = tick;
});
after(() => h.teardown());

const tile = (mobile) => `${mobile.getLocation().getX()},${mobile.getLocation().getY()}`;
const chatGroup = (f) => f.player.getPacketSender().getChatboxGroupId();

/** One tick of the world: `path` gets where Lawgof stands after it, `walked` the steps this player's client was sent. */
function tick(f) {
  f.tick++;
  f.walked = [];
  core.World.process();
  f.path?.push(tile(f.lawgof));
  const line = h.shown(f);
  if (line && f.said.at(-1)?.text !== line.text) f.said.push({ tick: f.tick, ...line });
}

function actor(t, at = [2566, 3457, 0]) {
  const f = h.actor(t, { at, done: [] });
  const session = f.player.getSession();
  session.setTurnPacketProcessor(() => f.connection.processTurnPackets(), () => f.connection.hasTurnInput?.() ?? false, () => null);
  f.player.setAttribute("dwarf-cannon:stage-schema", 1);
  h.quest(KEY).setStage(f.player, FIXED);
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet, ...rest) => {
    if (packet[0] === NPC_INFO) f.walked = readWalks(packet.subarray(3));
    return send(packet, ...rest);
  };
  core.World.markActiveRegionsDirty(); // as a login does: the region wakes up
  h.ticks(f, 6); // a fresh login is busy for its first ticks
  return f;
}

/** The step of each NPC the client already has that walks in this packet (Lawgof is the only one here). */
function readWalks(payload) {
  const data = payload.subarray(11);
  let bit = 0;
  const bits = (count) => {
    let value = 0;
    for (; count > 0; count--, bit++) value = value * 2 + ((data[bit >> 3] >> (7 - (bit & 7))) & 1);
    return value;
  };
  const walks = [];
  for (let count = bits(8); count > 0; count--) {
    if (!bits(1)) continue;
    const kind = bits(2);
    if (kind === 1) { walks.push(STEPS[bits(3)]); bits(1); }
    if (kind === 2) assert.fail("he walks, not runs");
  }
  return walks;
}

/** Lawgof on `from`, with his spawn's own tile and range. */
function lawgof(f, from = SPAWN) {
  const npc = h.spawn(f, N.CAPTAIN_LAWGOF, [...SPAWN, 0]);
  npc.getMovementCoordinator().setRadius(WANDER);
  npc.setLocation(new core.Location(...from, 0));
  return npc;
}

/** The talk up to the praise; `path` starts with its tick. */
async function toPraise(f, npc) {
  await h.talk(f, npc);
  f.lawgof = npc;
  for (let i = 0; i < 40 && h.shown(f)?.text !== PRAISE; i++) {
    f.path = [];
    if (h.shown(f)) await h.continueLine(f);
    else h.tick(f);
  }
  assert.equal(h.shown(f)?.text, PRAISE);
}
/** Keeps his wander roll from coming up. */
const still = (t) => t.mock.method(Math, "random", () => 0.999);

async function toVerdict(f) {
  await h.continueLine(f);
  const closed = f.tick;
  assert.equal(h.shown(f)?.text, undefined, "the chat closes on the continue");
  assert.ok(chatGroup(f) < 0, "no chat interface is left open");
  for (let i = 0; i < 10 && !h.shown(f)?.text; i++) h.tick(f);
  assert.ok(h.shown(f)?.text.startsWith(VERDICT), "his verdict follows");
  return f.tick - closed;
}

/** He is an ordinary NPC again: no hold or walk of the scene left, and he wanders once nobody talks to him. */
function assertReleased(npc) {
  assert.equal(npc.isScriptedMovement(), false);
  assert.equal(npc.hasFlag(core.NPC.IGNORES_CONVERSATION_FLAG), false);
  assert.equal(npc.getMovementQueue().size(), 0, "no walk is left queued");
}
function assertWanders(t, f, npc) {
  t.mock.restoreAll();
  let roll = 0;
  t.mock.method(Math, "random", () => [0.01, 0.2, 0.8][roll++ % 3]);
  const from = tile(npc);
  for (let i = 0; i < 30 && tile(npc) === from; i++) h.tick(f);
  assert.notEqual(tile(npc), from, "he wanders again");
}

test("a1f3b1ae t2989-2995: from 2566,3458 he walks 2566,3459 / 2566,3460 / 2565,3461, the first step with the line, and speaks 3 ticks after the close", async (t) => {
  still(t);
  const f = actor(t);
  await toPraise(f, lawgof(f, [2566, 3458]));
  assert.deepEqual(f.walked, [[0, 1]], "the client is sent the first step on the line's own tick");
  h.tick(f);
  assert.deepEqual(f.walked, [[0, 1]]);
  h.tick(f);
  assert.deepEqual(f.walked, [[-1, 1]]);
  assert.deepEqual(f.path, ["2566,3459", "2566,3460", "2565,3461"]);
  assert.equal(await toVerdict(f), 3);
  assert.equal(tile(f.lawgof), "2565,3461", "he stays by the cannon");
  assertReleased(f.lawgof);
});

test("a continue at once doesn't stop him: he walks on through the closed chat", async (t) => {
  still(t);
  const f = actor(t);
  await toPraise(f, lawgof(f, [2566, 3458]));
  assert.equal(await toVerdict(f), 3);
  assert.deepEqual(f.path, ["2566,3459", "2566,3460", "2565,3461", "2565,3461", "2565,3461"]);
});

test("835c79e4 t5510-5516: with the player on 2565,3461 he stays on 2566,3461", async (t) => {
  still(t);
  const f = actor(t, [2565, 3461, 0]);
  await toPraise(f, lawgof(f, [2566, 3461]));
  assert.equal(await toVerdict(f), 3);
  assert.equal(tile(f.lawgof), "2566,3461");
});

test("59a6ff70 t3153-3159: with the player on 2566,3460 he can't leave 2566,3459, and still speaks 3 ticks after the close", async (t) => {
  still(t);
  const f = actor(t, [2566, 3460, 0]);
  await toPraise(f, lawgof(f, [2566, 3459]));
  assert.equal(await toVerdict(f), 3);
  assert.equal(tile(f.lawgof), "2566,3459");
});

test("no wander roll turns him from the walk", async (t) => {
  still(t);
  const f = actor(t);
  await toPraise(f, lawgof(f, [2566, 3458]));
  t.mock.restoreAll();
  t.mock.method(Math, "random", () => 0.01); // every roll starts a wander, to the south-west
  h.ticks(f, 4);
  assert.deepEqual(f.path, ["2566,3459", "2566,3460", "2565,3461", "2565,3461", "2565,3461"]);
});

test("the talk goes on to the end: stage 9 on the close, and he wanders again", async (t) => {
  still(t);
  const f = actor(t);
  await toPraise(f, lawgof(f, [2566, 3458]));
  await toVerdict(f);
  for (let i = 0; i < 40 && h.shown(f); i++) {
    if (h.shown(f).who === "menu") await h.choose(f, "Okay then, just for you!");
    else await h.continueLine(f);
  }
  assert.equal(h.stage(f), 9);
  assertWanders(t, f, f.lawgof);
});

const item = (f, id) => f.player.getInventory().getItems().findIndex((entry) => entry?.getId() === id);
async function useItem(f, id, option) {
  await f.connection.dispatch([{ type: "inventory_action", itemId: id, slot: item(f, id), widgetId: 3214, option }]);
}
const leavers = {
  "a walk click": async (f) => { await f.connection.dispatch([{ type: "move", worldX: 2571, worldY: 3455, modifierFlags: 0, run: false }]); },
  "a teleport tablet": async (f) => { await useItem(f, TABLET, "Break"); },
  "an ectophial": async (f) => { await useItem(f, core.ItemIdentifiers.ECTOPHIAL, "Empty"); },
  "a teleport spell": async (f) => {
    const { widgetId } = core.CacheDefinitions.getSpellByName("Varrock Teleport");
    await f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1 }]);
  },
  "being moved": async (f) => { f.player.moveTo(new core.Location(3222, 3218, 0)); },
  "a death": async (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "a logout": async (f) => { core.World.removeNow(f.player); },
};
const near = (x, y) => (f) => Math.abs(f.player.getLocation().getX() - x) <= 3 && Math.abs(f.player.getLocation().getY() - y) <= 3;
const LANDS = { "a walk click": near(2571, 3455), "a teleport tablet": near(3213, 3424), "an ectophial": near(3659, 3522), "a teleport spell": near(3213, 3424), "being moved": near(3222, 3218), "a death": (f) => tile(f.player) !== "2566,3457" };
for (const [name, leave] of Object.entries(leavers)) {
  for (const closed of [false, true]) {
    test(`${name} ${closed ? "after the chat closed" : "with the line open"}: he stops there and wanders on, the stage stays 8`, async (t) => {
      still(t);
      const f = actor(t);
      for (const [id, amount] of [[TABLET, 1], [core.ItemIdentifiers.ECTOPHIAL, 1], [554, 1], [556, 3], [563, 1]]) f.player.getInventory().add(new core.Item(id, amount), false);
      f.player.getSkillManager().setMaxLevels(core.Skill.MAGIC, 99).setCurrentLevel(core.Skill.MAGIC, 99, false);
      const npc = lawgof(f, [2566, 3458]);
      await toPraise(f, npc);
      if (closed) await h.continueLine(f);
      const said = f.said.length;
      await leave(f);
      h.tick(f);
      h.tick(f);
      assertReleased(npc);
      const stopped = tile(npc);
      h.ticks(f, 10);
      assert.equal(tile(npc), stopped, "he doesn't finish the walk without them");
      assert.equal(h.quest(KEY).getStage(f.player), FIXED);
      if (LANDS[name]) assert.ok(LANDS[name](f), `${name} took the player away: ${tile(f.player)}`);
      assert.equal(f.said.slice(said).some((line) => line.text.startsWith(VERDICT)), false, "his verdict doesn't follow the player");
      const g = actor(t);
      assertWanders(t, g, npc);
      still(t);
      await h.talk(g, npc);
      assert.equal(h.shown(g)?.text, "Hello again.", "the next player can talk to him");
    });
  }
}

test("the player's tasks cancelled on any tick of the look: he is let go, and answers a new click", async (t) => {
  still(t);
  // The line comes on tick 0, its continue on tick 3, the verdict on tick 6.
  for (let cancelled = 0; cancelled <= 7; cancelled++) {
    const f = actor(t);
    const npc = lawgof(f, [2566, 3458]);
    await toPraise(f, npc);
    for (let at = 0; at <= 9; at++) {
      if (at === cancelled) {
        core.TaskManager.cancelTasks(f.player);
        core.TaskManager.cancelTasks(f.player.getIndex());
      }
      if (at === 2) await h.continueLine(f);
      else h.tick(f);
    }
    assertReleased(npc);
    assert.deepEqual(f.path.slice(0, 3), ["2566,3459", "2566,3460", "2565,3461"], `cancelled on tick ${cancelled}: he walks on`);
    const spoke = f.said.some((line) => line.text.startsWith(VERDICT));
    assert.equal(spoke, cancelled <= 2 || cancelled >= 6, `cancelled on tick ${cancelled}`);
    await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 1 }]);
    h.ticks(f, 8);
    assert.equal(h.shown(f)?.text, "Hello again.", `cancelled on tick ${cancelled}`);
    assert.equal(h.stage(f), FIXED);
    core.World.getNpcs().remove(npc);
    f.player.moveTo(new core.Location(3222, 3218, 0));
    h.tick(f);
  }
});

test("a second Talk-to during the look starts the talk again; he stops", async (t) => {
  still(t);
  const f = actor(t);
  const npc = lawgof(f, [2566, 3458]);
  await toPraise(f, npc);
  await h.continueLine(f);
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 1 }]);
  h.ticks(f, 8);
  assert.equal(h.shown(f)?.text, "Hello again.");
  assertReleased(npc);
  assert.equal(h.stage(f), FIXED);
});

test("another player's Talk-to during the walk: he stops and turns to them, and both talks go on", async (t) => {
  still(t);
  const f = actor(t);
  const g = actor(t, [2567, 3459, 0]);
  const npc = lawgof(f, [2566, 3458]);
  await toPraise(f, npc);
  await g.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 1 }]);
  h.tick(f);
  for (let i = 0; i < 5 && !h.shown(g); i++) h.tick(f);
  assert.equal(h.shown(g)?.text, "Hello again.");
  assertReleased(npc);
  assert.equal(npc.getInteractingMobile(), g.player);
  const stopped = tile(npc);
  assert.equal(await toVerdict(f), 3, "the first player's verdict still comes");
  g.lawgof = npc;
  await h.continueLine(g);
  h.ticks(g, 6);
  assert.equal(tile(npc), stopped, "he stays with the second player");
});

test("a player he no longer faces doesn't pull him from the one he does; that one's own praise does send him", async (t) => {
  still(t);
  const f = actor(t);
  const g = actor(t, [2567, 3458, 0]);
  const npc = lawgof(f, [2566, 3458]);
  await h.talk(f, npc);
  await h.talk(g, npc);
  assert.ok(h.shown(f) && h.shown(g), "both are in a talk with him");
  f.lawgof = g.lawgof = npc;
  for (let i = 0; i < 40 && h.shown(f)?.text !== PRAISE; i++) await h.continueLine(f);
  assert.equal(await toVerdict(f), 3);
  assert.equal(tile(npc), "2566,3458");
  assertReleased(npc);
  for (let i = 0; i < 40 && h.shown(g)?.text !== PRAISE; i++) await h.continueLine(g);
  assert.equal(tile(npc), "2566,3459", "his first step, for the second player");
  assert.equal(await toVerdict(g), 3);
  assert.equal(tile(npc), "2565,3461");
  assertReleased(npc);
});
