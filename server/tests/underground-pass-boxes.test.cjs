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
  "the tunnel down to the dwarves": { stage: STAGE.LAIR, at: [2150, 4546, 1], loc: [Lair.LOC.TUNNEL_DOWN, [2150, 4545]],
    text: "You climb down through the tunnel." },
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
const inHand = (itemId, onto) => (f) => exits.send(f, { type: "inventory_use_on", slot: f.player.getInventory().getSlotForItemId(itemId), itemId,
  target: { kind: "inventory", slot: f.player.getInventory().getSlotForItemId(onto) } });
/** `then`: how many Continues the box in question is after the first. `kind`: a make menu or a prompt in place of a chatbox. */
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
  "the cloths' prompt": { kind: "prompt", at: [2452, 9716, 0], open: objectOption(Upper.LOC.EQUIPMENT, [2452, 9715]) },
  "the wrapping menu": { kind: "make", at: [2451, 9716, 0], items: [[ITEM.STEEL_ARROW, 5], ITEM.DAMP_CLOTH, ITEM.DAMP_CLOTH], open: inHand(ITEM.DAMP_CLOTH, ITEM.STEEL_ARROW) },
  "the lighting menu": { kind: "make", at: [2451, 9716, 0], items: [[ITEM.STEEL_UNLIT, 3], ITEM.TINDERBOX], open: inHand(ITEM.TINDERBOX, ITEM.STEEL_UNLIT) },
};
const FARE = new Set([563, 554, 556, 8007]);
const state = (f) => JSON.stringify([upass().getStage(f.player), Number(f.player.getAttribute(BITS_ATTRIBUTE)) | 0,
  f.player.getInventory().getItems().filter((item) => item?.getId() > 0 && !FARE.has(item.getId())).map((item) => [item.getId(), item.getAmount()])]);
const isUp = (f, kind) => kind === "prompt" ? f.player.getPacketSender().hasInputPrompt()
  : kind === "make" ? f.player.getCreationMenu() != null && f.player.getPacketSender().isSubInterfaceOpen(270)
    : f.player.getPacketSender().getChatboxGroupId() >= 0;
function answerOf(f, kind) {
  if (kind === "prompt") return { type: "dialogue_amount", amount: 3 };
  if (kind === "make") return { type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 1 };
  const group = f.player.getPacketSender().getChatboxGroupId();
  if (group === 219) return { type: "dialogue_continue", widgetId: H.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 };
  return { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : group === 229 ? 4 : 0), childIndex: -1 };
}
async function opened(t, box) {
  const f = player(t, { stage: box.stage ?? STAGE.BRIDGE, at: box.at, bits: box.bits ?? 0, items: box.items ?? [] });
  exits.fare(f);
  for (const skill of [core.Skill.HITPOINTS, core.Skill.THIEVING, core.Skill.AGILITY]) f.player.getSkillManager().setMaxLevels(skill, 80, false).setCurrentLevels(skill, 80, false);
  await box.open(f);
  for (let i = 0; i < 8 && !isUp(f, box.kind); i++) step(f);
  for (let i = 0; i < (box.then ?? 0); i++) { await exits.send(f, answerOf(f, box.kind)); step(f); }
  assert.ok(isUp(f, box.kind), "it is up");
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
      // A tab and the orb leave a make menu and a prompt, an emote a prompt; one of the same kind takes the click meant for the first.
      const f = await opened(t, box), packet = answerOf(f, box.kind), had = state(f), stage = upass().getStage(f.player);
      const what = `${way}, answered ${wait ? "a tick later" : "at once"}`;
      if (way === "a side tab" || (box.kind && way === "the run orb") || (box.kind === "prompt" && way === "an emote")) {
        await act(f);
        step(f);
        assert.ok(isUp(f, box.kind), `${way} leaves it`);
        continue;
      }
      if (box.kind === "make" && way === "a make menu") continue;
      if (box.kind === "prompt" && way === "an amount prompt") continue;
      await act(f);
      step(f, wait);
      const own = isUp(f, box.kind) && !stays;
      if (way !== "another feature's box" && !(way === "a make menu" && box.kind === "make")) await exits.send(f, packet);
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
    await exits.send(b, answerOf(a, box.kind));
    step(b, 2);
    exits.LEAVE["moved away"](b);
    step(b);
    step(a);
    assert.ok(isUp(a, box.kind) && isBusy(a), name);
    assert.equal(state(a), had, name);
  }
});

test("an item is taken from the slot it was offered from, and nothing advances once it is gone", async (t) => {
  // The orb and the cat, each held up for some ticks: moved to another slot, then a second one in the first's place.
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

  const two = player(t, { stage: STAGE.NILOOF, at: [2158, 4567, 1], items: [ITEM.CAT, ITEM.CAT] });
  await exits.send(two, { type: "item_on_object", objectId: Lair.LOC.WITCH_DOOR, x: 2158, y: 4566, itemId: ITEM.CAT, slot: 1, widgetId: core.Inventory.INTERFACE_ID });
  for (let i = 0; i < 12; i++) step(two);
  assert.deepEqual([0, 1].map((slot) => two.player.getInventory().getItems()[slot].getId() === ITEM.CAT), [true, false], "the one that was used");
});

test("a replacement window that already closed invalidates a prompt or make answer", async (t) => {
  for (const box of Object.values(BOXES).filter(({ kind }) => kind === "prompt" || kind === "make")) {
    for (const wait of [0, 1]) {
      const f = await opened(t, box), had = state(f), packet = answerOf(f, box.kind);
      f.player.setInterfaceId(12);
      f.player.setInterfaceId(-1);
      step(f, wait);
      await exits.send(f, packet);
      step(f, 2);
      assert.equal(state(f), had);
      assert.equal(isBusy(f), false);
    }
  }
});

test("Inventory with slot zero occupied leaves the arrow menu usable", async (t) => {
  const box = BOXES["the wrapping menu"], f = await opened(t, box);
  const inv = f.player.getInventory();
  assert.equal(inv.getItems()[0].getId(), ITEM.STEEL_ARROW);
  await exits.CLICKS["a side tab"](f);
  step(f);
  assert.ok(isUp(f, box.kind));
  await exits.send(f, answerOf(f, box.kind));
  step(f);
  assert.equal(inv.getAmount(ITEM.STEEL_UNLIT), 1);
});

test("an instant or held replacement prompt keeps its reply over the wrapping menu", async (t) => {
  for (const wait of [0, 1]) for (const amount of [true, false]) {
    const f = await opened(t, BOXES["the wrapping menu"]), had = state(f);
    const replies = [], action = { execute(value) { replies.push(value); } };
    if (amount) {
      f.player.setEnteredAmountAction(action);
      f.player.getPacketSender().sendEnterAmountPrompt("Amount?");
    } else {
      f.player.setEnteredSyntaxAction(action);
      f.player.getPacketSender().sendEnterInputPrompt("Name?");
    }
    step(f, wait);
    await f.connection.dispatch([amount ? { type: "dialogue_amount", amount: 2 } : { type: "dialogue_input", value: "abc" }, answerOf(f, "make")]);
    f.connection.processTurnPackets();
    step(f);
    assert.deepEqual(replies, [amount ? 2 : "abc"]);
    assert.equal(state(f), had);
  }
});

test("a queued Continue cannot answer the same widget after a remount", async (t) => {
  const f = await opened(t, pipe), sender = f.player.getPacketSender();
  await exits.send(f, answerOf(f));
  const owner = sender.getChatboxOwner(), group = sender.getChatboxGroupId();
  sender.withChatboxOwner(owner, () => sender.sendChatboxInterface(group));
  f.connection.processTurnPackets();
  step(f);
  assert.equal(sender.getChatboxGroupId(), group);
  assert.equal(H.shown(f)?.text, Upper.TEXT.PIPE_WARN);
  await answerWarning(f);
});

test("an interface stop invalidates the queued cloth amount", async (t) => {
  const box = BOXES["the cloths' prompt"], f = await opened(t, box), had = state(f);
  await exits.send(f, answerOf(f, box.kind));
  f.player.stopAction();
  f.connection.processTurnPackets();
  step(f, 2);
  assert.equal(state(f), had);
  assert.equal(isBusy(f), false);
});

for (const group of [219, 229]) {
  test(`queued replies to ${group} leave a native replacement usable immediately and after a tick`, async (t) => {
    for (const wait of [0, 1]) {
      const f = await opened(t, group === 219 ? BOXES["the spear trap's menu"] : pipe);
      const reply = answerOf(f);
      assert.equal(reply.widgetId >>> 16, group);
      const click = { type: "widget_action", widgetId: reply.widgetId, groupId: group, childId: reply.widgetId & 65535,
        buttonNum: 1, slot: reply.childIndex, itemId: -1 };
      await f.connection.dispatch([click, reply]);
      let picks = 0;
      const line = group === 219
        ? new core.OptionDialogue(0, { executeOption() { picks++; } }, "One", "Two")
        : new core.StatementDialogue(0, "Replacement");
      const manager = f.player.getDialogueManager();
      manager.startDialogues(new core.DialogueChainBuilder().add(line));
      if (wait) step(f);
      else f.connection.processTurnPackets();
      assert.equal(picks, 0);
      assert.equal(manager.getCurrent(), line);
      await f.connection.dispatch([{ ...reply }]);
      f.connection.processTurnPackets();
      if (group === 219) assert.equal(picks, 1);
      else assert.notEqual(manager.getCurrent(), line);
    }
  });
}

test("queued cloth amount cannot be claimed between logout request and removal", async (t) => {
  const f = await opened(t, BOXES["the cloths' prompt"]);
  await f.connection.dispatch([answerOf(f, "prompt")]);
  f.player.requestLogout();
  assert.equal(f.player.isLeavingWorld(), true);
  f.connection.processTurnPackets();
  assert.equal(f.player.getInventory().getAmount(ITEM.DAMP_CLOTH), 0);
  assert.equal(isUp(f, "prompt"), false);
  assert.ok(!f.player.getEnteredAmountAction());
});

for (const [action, input, output, success] of [
  ["wrapping", ITEM.STEEL_ARROW, ITEM.STEEL_UNLIT, [Upper.TEXT.WRAP_ONE, Upper.TEXT.WRAP]],
  ["lighting", ITEM.STEEL_UNLIT, ITEM.STEEL_LIT, [Upper.TEXT.LIGHT_ONE, Upper.TEXT.LIGHT]],
]) {
  const box = BOXES[`the ${action} menu`];
  const wrap = action === "wrapping";
  const cap = 0x7fffffff;
  for (const amount of [1, 3]) {
    test(`${action} ${amount} in a full pack respects arrow capacity`, async (t) => {
      // Fill the destination after opening the menu so the reply must check again.
      for (const room of amount === 1 ? [null, 0] : [null, 1, 0]) {
        const items = [[input, amount], ...(wrap ? Array(amount).fill(ITEM.DAMP_CLOTH) : [ITEM.TINDERBOX])];
        if (room !== null) items.push([output, amount === 1 ? cap : 1]);
        while (items.length < 28) items.push(ITEM.BUCKET);
        const f = player(t, { stage: STAGE.BRIDGE, at: box.at, items });
        const inv = f.player.getInventory(), slot = inv.getSlotForItemId(input);
        assert.equal(inv.getFreeSlots(), 0);
        await box.open(f);
        step(f, 2);
        assert.equal(isUp(f, "make"), amount > 1);
        if (amount > 1) {
          if (!wrap && room === null) {
            await exits.send(f, answerOf(f, "make"));
            step(f, 3);
            assert.equal(inv.getAmount(input), amount);
            assert.equal(inv.getAmount(output), 0);
            await box.open(f);
            step(f, 2);
          }
          if (room !== null) inv.set(inv.getSlotForItemId(output), new core.Item(output, cap - room));
          await exits.send(f, { ...answerOf(f, "make"), childIndex: amount });
          step(f, 3);
        }
        const made = room ?? amount;
        assert.equal(inv.getAmount(input), amount - made);
        assert.equal(inv.getAmount(output), room === null ? amount : cap);
        assert.equal(inv.getAmount(ITEM.DAMP_CLOTH), wrap ? amount - made : 0);
        assert.equal(inv.getAmount(ITEM.TINDERBOX), wrap ? 0 : 1);
        if (room === null) assert.equal(inv.getItems()[slot].getId(), output);
        assert.deepEqual(f.messages.map(({ text }) => text).filter((line) => success.includes(line)),
          made ? [success[made === 1 ? 0 : 1]] : []);
      }
    });
  }
}

for (const change of ["removed", "replaced with coins"]) {
  test(`lighting rechecks the tinderbox when ${change} and allows a retry`, async (t) => {
    const box = BOXES["the lighting menu"], f = await opened(t, box);
    const inv = f.player.getInventory(), slot = inv.getSlotForItemId(ITEM.TINDERBOX);
    inv.set(slot, new core.Item(change === "removed" ? -1 : 995, 1));
    await exits.send(f, answerOf(f, "make"));
    step(f, 3);
    assert.equal(inv.getAmount(ITEM.STEEL_UNLIT), 3);
    assert.equal(inv.getAmount(ITEM.STEEL_LIT), 0);
    assert.equal(inv.getAmount(995), change === "removed" ? 0 : 1);
    inv.set(slot, new core.Item(ITEM.TINDERBOX, 1));
    await box.open(f);
    step(f, 2);
    assert.ok(isUp(f, "make"));
    await exits.send(f, answerOf(f, "make"));
    step(f, 3);
    assert.equal(inv.getAmount(ITEM.STEEL_UNLIT), 2);
    assert.equal(inv.getAmount(ITEM.STEEL_LIT), 1);
  });
}

test("a stopped forced move invalidates the queued cloth claim", async (t) => {
  const f = await opened(t, BOXES["the cloths' prompt"]);
  await f.connection.dispatch([answerOf(f, "prompt")]);
  exits.LEAVE["a forced move"](f).stop();
  assert.equal(f.player.getForceMovement(), null);
  f.connection.processTurnPackets();
  step(f, 2);
  assert.equal(f.player.getInventory().getAmount(ITEM.DAMP_CLOTH), 0);
});

test("a queued cloth reply leaves a replacement amount prompt usable", async (t) => {
  const f = await opened(t, BOXES["the cloths' prompt"]), answers = [];
  await f.connection.dispatch([answerOf(f, "prompt")]);
  f.player.setEnteredAmountAction({ execute: (amount) => answers.push(amount) });
  f.player.getPacketSender().sendEnterAmountPrompt("Replacement");
  f.connection.processTurnPackets();
  assert.deepEqual(answers, []);
  await f.connection.dispatch([{ type: "dialogue_amount", amount: 7 }]);
  f.connection.processTurnPackets();
  assert.deepEqual(answers, [7]);
});
