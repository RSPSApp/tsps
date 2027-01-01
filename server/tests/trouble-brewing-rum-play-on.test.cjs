// Run after `yarn build`: node --test tests/trouble-brewing-rum-play-on.test.cjs
// What may go on beside the rum: All Settings or its amount prompt open, a walk under way, and any window opened over
// its questions, as a teleport tablet allows. Real client bytes and World.process, with every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const WorldDefinition = require("../dist/game/definition/WorldDefinition");
const Common = require("../plugins/minigames/troublebrewing/Common.TroubleBrewing");

const START = [3222, 3218, 0], OUTSIDE = "3816,3024,0";
const RED = 8940;
const IF_BUTTON1 = 23, IF_BUTTONX = 91, RESUME = 62;
const CHAT = (162 << 16) | 568, CONTINUE = (229 << 16) | 4, OPTIONS = (219 << 16) | 1;
let core;
before(async () => {
  await h.setup([START, [3816, 3024, 0]], { definitions: true });
  core = h.core;
});
after(h.teardown);

const hi = (v) => (v >> 8) & 255, lo = (v) => v & 255, add = (v) => (v + 128) & 255;
const wide = (uid) => [hi(uid >>> 16), lo(uid >>> 16), hi(uid), lo(uid)];
const send = (f, bytes) => f.connection.dispatch(decodeClientPackets(Buffer.from(bytes)));
const button = (uid, slot = 65535) => [IF_BUTTON1, ...wide(uid), hi(slot), lo(slot), 255, 255];
const resume = (uid, child) => [RESUME, hi(child), add(child), ...wide(uid)];
const walk = (x, y) => [16, hi(y), add(y), 0, hi(x), add(x), 128, 0];
const go = (ticks) => { for (let i = 0; i < ticks; i++) core.World.process(); };

function actor(t, { boat = false, pvp = false } = {}) {
  const f = h.actor(t, { at: START }), { player } = f;
  player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets(), () => f.connection.hasTurnInput());
  const emit = h.PM.emitCustomEvent.bind(h.PM);
  t.mock.method(Common.api, "emitCustomEvent", (name, e) => {
    if (name === "quest:is-complete" && e.key === "cabin_fever") e.complete = true;
    else emit(name, e);
  });
  const sea = { aboard: boat };
  t.mock.method(core.Sailing, "instanceAboard", (who) => (who === player && sea.aboard ? { containsDeckTile: () => true } : undefined));
  if (pvp) t.mock.method(WorldDefinition, "hasGlobalWorldTag", (tag) => tag === "pvp");
  player.getInventory().add(new core.Item(RED, 1));
  go(2);
  return Object.assign(f, {
    sea,
    rum: () => player.getInventory().getAmount(RED),
    chat: () => player.getPacketSender().getSubInterfaceAt(CHAT)?.groupId,
    at: () => Common.key(player.getLocation()),
  });
}

async function drink(f) {
  const slot = f.player.getInventory().getSlotForItemId(RED);
  const op = [2, 3, 4, 6, 7][core.CacheDefinitions.getItem(RED).inventoryActions.indexOf("Drink")];
  await send(f, [IF_BUTTONX, ...wide(149 << 16), hi(slot), lo(slot), hi(RED), lo(RED), op]);
  go(2);
}

/** Continue on the boat's line and Yes to each question, with `during` happening over each. */
async function accept(f, questions, during = null) {
  for (const group of questions) {
    await during?.();
    assert.equal(f.chat(), group, "the question stays up");
    assert.equal(f.rum(), 1, "nothing is spent before the last yes");
    await send(f, group === 229 ? resume(CONTINUE, 65535) : resume(OPTIONS, 1));
    go(1);
  }
  f.sea.aboard = false;
  go(8);
  assert.equal(f.at(), OUTSIDE);
  assert.equal(f.rum(), 0);
}

async function settings(f) {
  await send(f, button((116 << 16) | 32));
  go(1);
  assert.equal(f.player.getInterfaceId(), 134, "All Settings is open");
}

/** "Max hit hitsplats threshold" (280) clicked in All Settings: it asks for an amount and waits. */
async function threshold(f) {
  await settings(f);
  const { CacheDefinitions } = core;
  for (const [, id] of CacheDefinitions.getEnumValues(422)) {
    const category = CacheDefinitions.getStructParams(Number(id));
    const slot = [...CacheDefinitions.getEnumValues(Number(category.get(745)))].sort(([a], [b]) => a - b)
      .findIndex(([, row]) => Number(CacheDefinitions.getStructParams(Number(row)).get(1077)) === 280);
    if (slot < 0) continue;
    f.player.setAttribute("settings-view", Number(category.get(743)));
    await send(f, button((134 << 16) | 20, slot));
  }
  go(1);
  assert.equal(f.player.getPacketSender().hasInputPrompt(), true, "an amount prompt waits");
}

const TRIPS = [
  ["ashore", {}, []],
  ["aboard a boat", { boat: true }, [229, 219]],
  ["on a PvP world", { pvp: true }, [219]],
  ["aboard on a PvP world", { pvp: true, boat: true }, [219, 229, 219]],
];

for (const [name, where, questions] of TRIPS) {
  test(`All Settings open: rum drunk ${name} still works`, async (t) => {
    const f = actor(t, where);
    await settings(f);
    await drink(f);
    await accept(f, questions);
  });

  test(`an amount prompt waiting: rum drunk ${name} still works`, async (t) => {
    const f = actor(t, where);
    await threshold(f);
    await drink(f);
    await accept(f, questions);
  });

  if (!questions.length) continue;
  test(`walking: rum drunk ${name} keeps its question to the end of the walk`, async (t) => {
    const f = actor(t, where);
    await send(f, walk(3222, 3223));
    go(1);
    await drink(f);
    go(6);
    assert.notEqual(f.at(), "3222,3218,0", "the player walked");
    await accept(f, questions);
  });
}

const WINDOWS = [["equipment stats", (387 << 16) | 1], ["items kept on death", (387 << 16) | 5], ["All Settings", (116 << 16) | 32]];
for (const [name, where, questions] of TRIPS.filter(([, , asked]) => asked.length)) {
  for (const [window, uid] of WINDOWS) {
    test(`${window} opened over each question: rum drunk ${name} still works`, async (t) => {
      const f = actor(t, where);
      await drink(f);
      await accept(f, questions, async () => {
        // One opened over the boat's line stays up beside the question after it.
        if (!(f.player.getInterfaceId() > 0)) await send(f, button(uid));
        go(2);
        assert.ok(f.player.getInterfaceId() > 0, "the window is open");
      });
    });
  }

  test(`a movement hold over each question: rum drunk ${name} still works`, async (t) => {
    const f = actor(t, where), queue = f.player.getMovementQueue();
    await drink(f);
    await accept(f, questions, () => {
      queue.setBlockMovement(true);
      go(2);
      queue.setBlockMovement(false);
    });
  });

  test(`a walk set off on over the question closes it: rum drunk ${name} keeps the bottle`, async (t) => {
    const f = actor(t, where);
    await drink(f);
    assert.equal(f.chat(), questions[0]);
    await send(f, walk(3222, 3223));
    go(2);
    assert.equal(f.chat(), undefined);
    assert.equal(f.rum(), 1);
  });
}

test("equipment stats open: the drink is refused with a message and keeps the bottle", async (t) => {
  const f = actor(t);
  await send(f, button((387 << 16) | 1));
  go(1);
  assert.ok(f.player.getInterfaceId() > 0);
  await drink(f);
  go(8);
  assert.ok(f.messages.some(({ text }) => text === "You cannot do that right now."));
  assert.equal(f.rum(), 1);
  assert.equal(f.at(), "3222,3218,0");
});
