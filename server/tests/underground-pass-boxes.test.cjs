// From server/: node --test tests/underground-pass-boxes.test.cjs (after yarn build).
//
// Underground Pass's message boxes, item boxes and menus: busy (varbit 12393) and the fade stay up as long as the box is,
// and go however it closes: Continue (rsprox.com 8034ff95 t637, t1706, t1736, t1774), a walk (c8df92f4 t2715), Escape, a
// teleport, a death or another feature's box. Real clicks, real packets, real plugins, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { STAGE, BIT, ITEM, BITS_ATTRIBUTE } = require("../plugins/quests/undergroundpass/Common.UndergroundPass");
const Upper = require("../plugins/quests/undergroundpass/Upper.UndergroundPass");
const Maze = require("../plugins/quests/undergroundpass/Maze.UndergroundPass");
const Lair = require("../plugins/quests/undergroundpass/Lair.UndergroundPass");

const BUSY = 12393, ATMOSPHERE = (161 << 16) | 1, FULL_WELL = 0x1ffff, LUMBRIDGE = [3222, 3218, 0];
let core;
const upass = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "underground_pass");

before(async () => {
  core = await H.boot();
  for (const [x, y] of [[2433, 3313], [2495, 9716], [2375, 9610], [2371, 9666], [2397, 9605], [2430, 9675], [2418, 9681],
    [2382, 9668], [2370, 9718], [2173, 4725], [2150, 4546], [2336, 9794], [2451, 9688], [2482, 9715],
    [2158, 4566], [2327, 9799], [2371, 9603], [2417, 9657], LUMBRIDGE, [3212, 3424]]) {
    core.RegionManager.loadMapFiles(x, y);
  }
});
after(() => H.shutdown());

function player(t, { stage, at, bits = 0, items = [] }) {
  const f = H.actor(t, { at, items });
  upass().setStage(f.player, stage);
  f.player.setAttribute(BITS_ATTRIBUTE, bits);
  // At the packets themselves: closing a chatbox is a call inside another.
  const sender = f.player.getPacketSender(), varbit = sender.sendVarbit.bind(sender);
  f.busy = [];
  sender.sendVarbit = (id, value, ...rest) => { if (id === BUSY) f.busy.push({ tick: f.tick, value }); return varbit(id, value, ...rest); };
  return f;
}
const step = (f, count = 1) => { for (let i = 0; i < count; i++) { H.tick(f); AreaManager.process(f.player); } };
const isBusy = (f) => f.busy.at(-1)?.value === 1;
const faded = (f) => f.player.getPacketSender().getSubInterfaceAt(ATMOSPHERE) !== undefined;
const spot = (tile) => new core.Location(...tile);

/** A scene that ends with a box: who clicks what, from where, and the box. */
const ENDINGS = {
  "the cave entrance": { stage: STAGE.KOFTIK, at: [2435, 3315, 0], loc: [Upper.LOC.CAVE_ENTRANCE, [2433, 3313]], text: Upper.TEXT.ENTER },
  "the tunnel out of the unicorn room": { stage: STAGE.BOULDER, at: [2375, 9610, 0], loc: [3219, [2375, 9611]], text: Maze.TEXT.TUNNEL },
  // Koftik heard already; his first talk is below.
  "the temple doors": { stage: STAGE.BOULDER, at: [2370, 9719, 0], bits: FULL_WELL | (1 << BIT.CAVE_UNICORN) | (1 << BIT.KOFTIK_CHAT), loc: [3221, [2368, 9719]], text: Maze.TEXT.DOORS },
};
async function toEnding(t, scene) {
  const f = player(t, scene);
  const [id, [x, y]] = scene.loc;
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  for (let i = 0; i < 25 && H.shown(f)?.text !== scene.text; i++) step(f);
  assert.equal(H.shown(f)?.text, scene.text);
  return f;
}
const send = (packet) => async (f) => { await f.connection.dispatch([typeof packet === "function" ? packet(f) : packet]); };
const EXITS = {
  Continue: send({ type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 }),
  "a walk": send((f) => ({ type: "move", worldX: f.player.getLocation().getX() - 1, worldY: f.player.getLocation().getY(), modifierFlags: 0, run: false })),
  Escape: send({ type: "interface_close" }),
};
const TAKEN = {
  "a teleport": (f) => f.player.moveTo(spot(LUMBRIDGE)),
  "a teleport's cast": (f) => core.TeleportHandler.teleport(f.player, spot(LUMBRIDGE), core.TeleportType.NORMAL, false),
  "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "another feature's box": (f) => core.StatementDialogue.send(f.player, "Another feature's box."),
};

for (const [name, scene] of Object.entries(ENDINGS)) {
  test(`${name}: busy and the fade stay until the last box closes`, async (t) => {
    for (const [way, leave] of [...Object.entries(EXITS), ...Object.entries(TAKEN)]) {
      const f = await toEnding(t, scene);
      step(f, 2);
      assert.ok(isBusy(f), `${way}: busy while the box is up`);
      assert.ok(faded(f), `${way}: the fade is still up`);
      assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false, "free to walk off");
      await leave(f);
      // The player's own way out closes both on that tick; what takes them out of it, by the next.
      step(f, way in EXITS ? 1 : 2);
      if (way === "a teleport's cast") {
        assert.ok(isBusy(f), "the teleport's own busy stays up on the way");
        step(f, 6);
      }
      assert.equal(isBusy(f), false, `${way}: busy goes with the box`);
      assert.equal(faded(f), false, `${way}: so does the fade`);
      if (way === "another feature's box") {
        assert.equal(f.player.getPacketSender().getChatboxGroupId(), 229, "the other box stays");
        await EXITS.Continue(f);
        step(f);
        assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, "and its Continue closes it");
      }
    }
  });
}

test("the temple doors: busy and the fade stay through Koftik's first talk, and go as it ends (8034ff95 t2108-2145, c8df92f4 t4151-4186)", async (t) => {
  const doors = { ...ENDINGS["the temple doors"], bits: FULL_WELL | (1 << BIT.CAVE_UNICORN) };
  for (const [way, leave] of [["Continue"], ...Object.entries(EXITS).filter(([name]) => name !== "Continue"), ...Object.entries(TAKEN)]) for (const lines of way === "Continue" ? [0] : [0, 3]) {
    const f = await toEnding(t, doors), what = `${way}, ${lines} lines in`;
    step(f, 2);
    await EXITS.Continue(f);
    step(f);
    assert.equal(H.shown(f)?.text, "Ah, you've arrived. We've been waiting for you.", what);
    for (let i = 0; way === "Continue" ? H.shown(f) : i < lines; i++) {
      assert.ok(isBusy(f) && faded(f), `${what}: both up at line ${i}`);
      step(f, 2);
      assert.ok(isBusy(f) && faded(f), `${what}: and as it is read`);
      await H.continueLine(f);
      assert.ok(i < 20);
    }
    if (leave) {
      assert.ok(isBusy(f) && faded(f), what);
      await leave(f);
      step(f, 2); // a talk's end shows by the next tick
      if (way === "a teleport's cast") step(f, 6);
    }
    assert.deepEqual([isBusy(f), faded(f)], [false, false], `${what}: both go`);
  }
});

test("an item box: busy the tick after it opens, until it closes (8034ff95 t1700-1706)", async (t) => {
  const f = player(t, { stage: STAGE.WELL, at: [2397, 9605, 0] });
  await f.connection.dispatch([{ type: "object_option", id: 3267, x: 2398, y: 9605, clickType: 2 }]);
  for (let i = 0; i < 6 && !H.shown(f); i++) step(f);
  assert.equal(H.shown(f)?.text, Maze.TEXT.RAILING);
  assert.equal(f.busy.length, 0);
  step(f);
  assert.ok(isBusy(f));
  await H.continueLine(f);
  assert.equal(isBusy(f), false);
  assert.equal(f.player.getInventory().getAmount(ITEM.RAILING), 1);
});

/** Menus and boxes with a question: left open, nothing of them is left. */
const QUESTIONS = {
  "a spear trap's menu": { at: [2429, 9675, 0], loc: [Upper.LOC.SPEAR_TRAP, [2430, 9675]] },
  "a flat rock's box": { at: [2418, 9680, 0], loc: [Upper.LOC.FLAT_ROCK, [2418, 9681]] },
  "the log trap's box": { at: [2383, 9668, 0], loc: [Upper.LOC.LOG_TRAP, Upper.LOC.LOG_TRAP_AT ?? [2382, 9668]] },
  "the pipe's box": { at: [2451, 9688, 0], loc: [Upper.LOC.PIPE, [2451, 9689]] },
};
for (const [name, scene] of Object.entries(QUESTIONS)) {
  test(`${name}: walked away from, busy goes and its answer does nothing`, async (t) => {
    for (const [way, leave] of [["a walk", EXITS["a walk"]], ["a teleport", TAKEN["a teleport"]], ["a death", TAKEN["a death"]]]) {
      const f = player(t, { stage: STAGE.BRIDGE, ...scene });
      const [id, [x, y]] = scene.loc;
      await f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
      for (let i = 0; i < 8 && !H.shown(f); i++) step(f);
      const shown = H.shown(f);
      assert.ok(shown, "the question is up");
      step(f, 2);
      assert.ok(isBusy(f), "busy while it is up");
      const answer = shown.who === "menu" ? { type: "dialogue_continue", widgetId: H.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 }
        : { type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 };
      await leave(f);
      await f.connection.dispatch([answer]);
      step(f, 2);
      assert.equal(isBusy(f), false, `${way}: busy goes`);
      assert.equal(H.shown(f), null, `${way}: no menu follows`);
      assert.ok(!f.messages.some(({ text }) => text === Upper.TEXT.DISARM_TRY), `${way}: nothing is tried`);
    }
  });
}

// ---- every box, menu and prompt by every way out ---------------------------------------------------------------------
const exits = require("./underground-pass-exits-harness.cjs")(() => core);
const ALL_ORBS = [5, 6, 7, 8];
const objectOption = (id, [x, y], clickType = 1) => (f) => exits.send(f, { type: "object_option", id, x, y, clickType });
const useOn = (itemId, objectId, [x, y]) => (f) => exits.send(f, { type: "item_on_object", objectId, x, y, itemId,
  slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: core.Inventory.INTERFACE_ID });
/** `then`: how many Continues the box in question is after the first. */
const BOXES = {
  "the spear trap's menu": { at: [2429, 9675, 0], open: objectOption(Upper.LOC.SPEAR_TRAP, [2430, 9675]) },
  "the flat rock's box": { at: [2418, 9680, 0], open: objectOption(Upper.LOC.FLAT_ROCK, [2418, 9681]) },
  "the log trap's box": { at: [2383, 9668, 0], open: objectOption(Upper.LOC.LOG_TRAP, [2382, 9668]) },
  "the log trap's menu": { at: [2383, 9668, 0], open: objectOption(Upper.LOC.LOG_TRAP, [2382, 9668]), then: 1 },
  "the pipe's box": { at: [2451, 9688, 0], open: objectOption(Upper.LOC.PIPE, [2451, 9689]) },
  "the pipe's menu": { at: [2451, 9688, 0], open: objectOption(Upper.LOC.PIPE, [2451, 9689]), then: 1 },
  "the bridge lever's menu": { at: [2437, 9716, 0], open: objectOption(Upper.LOC.BRIDGE_LEVER, [2436, 9716]) },
  "the well's first box": { at: [2417, 9673, 0], open: objectOption(Upper.LOC.WELL, [2416, 9674]) },
  "the railing's box": { stage: STAGE.WELL, at: [2397, 9604, 0], open: objectOption(3267, [2397, 9605], 2) },
  "the crate's box": { stage: STAGE.WELL, at: [2417, 9657, 0], open: objectOption(3360, [2417, 9658]) },
  "the horn's box": { stage: STAGE.BOULDER, at: [2370, 9602, 0], open: objectOption(3308, [2371, 9603]) },
  "the last badge's box": { stage: STAGE.BOULDER, bits: 0x1ffff & ~(1 << 16), at: [2372, 9718, 0], items: [ITEM.BADGES[2]], open: useOn(ITEM.BADGES[2], 3305, [2373, 9718]) },
  "the witch's door without the cat": { stage: STAGE.NILOOF, at: [2158, 4567, 1], open: objectOption(Lair.LOC.WITCH_DOOR, [2158, 4566]) },
  "the witch's door without the cat, the player's line": { stage: STAGE.NILOOF, at: [2158, 4567, 1], open: objectOption(Lair.LOC.WITCH_DOOR, [2158, 4566]), then: 1 },
  "the witch's chest": { stage: STAGE.NILOOF, bits: 1 << 9, at: [2157, 4565, 1], open: objectOption(Lair.LOC.WITCH_CHEST, [2157, 4564]) },
  "the brew barrel": { stage: STAGE.CHEST, at: [2326, 9799, 0], items: [ITEM.BUCKET], open: objectOption(Lair.LOC.BREW_BARREL, [2327, 9799]) },
};
const FARE = new Set([563, 554, 556, 8007]);
const state = (f) => JSON.stringify([upass().getStage(f.player), Number(f.player.getAttribute(BITS_ATTRIBUTE)) | 0,
  f.player.getInventory().getItems().filter((item) => item?.getId() > 0 && !FARE.has(item.getId())).map((item) => [item.getId(), item.getAmount()])]);
const isUp = (f) => f.player.getPacketSender().getChatboxGroupId() >= 0;
function answerOf(f) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  if (group === 219) return { type: "dialogue_continue", widgetId: H.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 };
  return { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : group === 229 ? 4 : 0), childIndex: -1 };
}
async function opened(t, box) {
  const f = player(t, { stage: box.stage ?? STAGE.BRIDGE, at: box.at, bits: box.bits ?? 0, items: box.items ?? [] });
  exits.fare(f);
  for (const skill of [core.Skill.HITPOINTS, core.Skill.THIEVING, core.Skill.AGILITY]) f.player.getSkillManager().setMaxLevels(skill, 80, false).setCurrentLevels(skill, 80, false);
  await box.open(f);
  for (let i = 0; i < 8 && !isUp(f); i++) step(f);
  for (let i = 0; i < (box.then ?? 0); i++) { await exits.send(f, answerOf(f)); step(f); }
  assert.ok(isUp(f), "it is up");
  step(f, 2);
  assert.ok(isBusy(f), "busy while it is up");
  return f;
}

const pipe = BOXES["the pipe's box"];
async function answerWarning(f) {
  assert.equal(H.shown(f)?.text, Upper.TEXT.PIPE_WARN);
  await EXITS.Continue(f);
  step(f);
  assert.deepEqual(H.MultiChatboxPrompt.getPending(f.player)?.options, ["Yes.", "No."]);
}

test("Inventory leaves the pipe warning usable", async (t) => {
  const f = await opened(t, pipe), sender = f.player.getPacketSender();
  assert.equal(f.player.getInventory().getSlotForItemId(563), 0);
  const owner = sender.getChatboxOwner();
  assert.ok(owner);
  assert.equal(sender.getChatboxGroupId(), 229);
  await exits.CLICKS["a side tab"](f);
  step(f);
  assert.equal(sender.getChatboxGroupId(), 229);
  assert.equal(sender.getChatboxOwner(), owner);
  await answerWarning(f);
});

for (const packet of [{ type: "dialogue_amount", amount: 7 }, { type: "dialogue_input", value: "ok" }]) {
  for (const wait of [0, 1]) test("The pipe ignores stale Continue after " + packet.type + " at tick " + wait, async (t) => {
    const f = await opened(t, pipe), stale = answerOf(f);
    assert.equal(H.shown(f)?.text, Upper.TEXT.PIPE_WARN);
    const sender = f.player.getPacketSender(), had = state(f), answers = [];
    const action = { execute(value) { answers.push(value); } };
    if (packet.type === "dialogue_amount") {
      f.player.setEnteredAmountAction(action);
      sender.sendEnterAmountPrompt("Amount?");
    } else {
      f.player.setEnteredSyntaxAction(action);
      sender.sendEnterInputPrompt("Text?");
    }
    step(f, wait);
    await f.connection.dispatch([packet, stale]);
    f.connection.processTurnPackets();
    assert.deepEqual(answers, [packet.amount ?? packet.value]);
    assert.equal(sender.getChatboxGroupId(), -1);
    step(f, 2);
    assert.equal(H.shown(f), null);
    assert.equal(state(f), had);
    assert.equal(isBusy(f), false);
    assert.deepEqual(exits.tile(f), pipe.at);
    await pipe.open(f);
    for (let i = 0; i < 8 && !isUp(f); i++) step(f);
    await answerWarning(f);
  });
}

for (const [name, box] of Object.entries(BOXES)) {
  test(`${name}: any way out ends it, its answer does nothing after, and what came in its place stays`, async (t) => {
    const ways = { ...exits.LEAVE, ...exits.TELEPORTS, ...exits.CLICKS, ...exits.WINDOWS, "another feature's box": [exits.otherBox, exits.otherUp] };
    for (const [way, how] of Object.entries(ways)) for (const wait of [0, 1]) {
      const [act, stays] = Array.isArray(how) ? how : [how];
      const f = await opened(t, box), packet = answerOf(f), had = state(f), stage = upass().getStage(f.player);
      const what = `${way}, answered ${wait ? "a tick later" : "at once"}`;
      if (way === "a side tab") {
        await act(f);
        step(f);
        assert.ok(isUp(f), `${way} leaves it`);
        continue;
      }
      await act(f);
      step(f, wait);
      const own = isUp(f) && !stays;
      if (way !== "another feature's box") await exits.send(f, packet);
      const said = f.messages.length;
      step(f, 2);
      assert.equal(own && wait > 0, false, `${what}: it is gone`);
      if (way === "a death") assert.equal(upass().getStage(f.player), stage, what);
      else assert.equal(state(f), had, `${what}: nothing given, taken or done`);
      if (stays && !(wait === 0 && way !== "another feature's box" && packet.childIndex > 0)) assert.ok(stays(f), `${what}: it stays up`);
      assert.equal(f.player.getMovementQueue().isMovementBlocked() && !/teleport|death|spell/.test(way), false, `${what}: no run has begun`);
      assert.deepEqual(f.messages.slice(said).filter(({ text }) => Object.values(Upper.TEXT).flat().includes(text)), [], `${what}: no word of it`);
      f.player.getPacketSender().sendInterfaceRemoval();
      step(f, /teleport|spell|tablet|death/.test(way) ? 9 : 1);
      assert.equal(isBusy(f), false, `${what}: busy goes`);
      assert.equal(faded(f), false, `${what}: no fade`);
    }
  });
}

test("a box of one player's is not another's", async (t) => {
  for (const [name, box] of Object.entries(BOXES)) {
    const a = await opened(t, box), had = state(a);
    const b = player(t, { stage: box.stage ?? STAGE.BRIDGE, at: box.at });
    await exits.send(b, answerOf(a));
    step(b, 2);
    exits.LEAVE["moved away"](b);
    step(b);
    step(a);
    assert.ok(isUp(a) && isBusy(a), name);
    assert.equal(state(a), had, name);
  }
});

test("an item is taken from the slot it was offered from, and nothing advances once it is gone", async (t) => {
  // The orb, held up for some ticks: moved to another slot, then a second one in the first's place.
  const orb = player(t, { stage: STAGE.BRIDGE, at: [2454, 9682, 0], items: [ITEM.ORBS[0], 590] });
  await useOn(ITEM.ORBS[0], Upper.LOC.FURNACE, [2454, 9683])(orb);
  for (let i = 0; i < 4 && !isBusy(orb); i++) step(orb);
  const slots = orb.player.getInventory(), [first, second] = [slots.getItems()[0].clone(), slots.getItems()[1].clone()];
  slots.setItem ? (slots.setItem(0, second), slots.setItem(1, first)) : (slots.set(0, second), slots.set(1, first));
  step(orb, 10);
  assert.equal(orb.player.getInventory().getAmount(ITEM.ORBS[0]), 1, "another slot's is not taken");
  assert.equal((Number(orb.player.getAttribute(BITS_ATTRIBUTE)) >> ALL_ORBS[0]) & 1, 0, "and the orb does not count");
  assert.equal(orb.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(isBusy(orb), false);
});
