// Run after `yarn build`: node --test tests/recruitment-drive-parity.test.cjs
//
// Recruitment Drive against the public recordings listed in docs/quests/recruitment-drive/README.md: the chat heads and breaks,
// the step into each room, a run that ends at a door, the scroll, the cargo, the bridge, the poured vials, and (ours) a full
// pack. Real packets and every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const HEADS = require("./helpers/recruitment-drive-heads.cjs");
const { h, CLICKS, at, box, send, each } = require("./helpers/tears-of-guthix-interrupts.cjs");
const Drive = require("../plugins/quests/quests/RecruitmentDrive.Quest");
const { ROOM, FALADOR, BESIDE_TIFFY, TIFFY, AMIK, setup, course, varbit, actor, finishChat, inRoom, orderFrom, lastRoom } = require("./helpers/recruitment-drive.cjs");

before(setup);
after(h.teardown);

/** Notes the head and words of every chat line as sent. */
function noteLines(f) {
  f.lines = [];
  const sender = f.player.getPacketSender(), heads = new Map();
  const animate = sender.sendInterfaceAnimation.bind(sender), write = sender.sendString.bind(sender);
  sender.sendInterfaceAnimation = (uid, id) => { heads.set(uid >>> 16, id); return animate(uid, id); };
  sender.sendString = (text, uid) => {
    if ([217, 231].includes(uid >>> 16) && (uid & 0xffff) === 6) f.lines.push({ who: uid >>> 16 === 217 ? "player" : "npc", text: String(text), head: heads.get(uid >>> 16) });
    return write(text, uid);
  };
}

test("all 69 recorded lines have their recorded head and breaks", async (t) => {
  const wanted = new Map(Object.entries(HEADS).flatMap(([who, lines]) => Object.entries(lines).map(([text, head]) => [`${who}: ${text}`, head])));
  assert.equal(wanted.size, 69);
  assert.equal([...wanted.keys()].filter((line) => line.includes("<br>")).length, 50);
  const seen = new Map();
  const play = async (options, scene) => {
    const f = actor(t, options);
    noteLines(f);
    await scene(f);
    // As sent: the player's own name stands where the recordings have theirs, and "boy", "gal" or "bean" by their looks.
    const name = f.player.getUsername();
    for (const { who, text, head } of f.lines) seen.set(`${who}: ${text.replaceAll(name, "[player name]").replace(/\bold (boy|gal|bean),/, "old [boy/gal/bean],")}`, head);
  };
  const talk = (npc, beside, picks) => async (f) => {
    await h.talk(f, h.spawn(f, npc, beside));
    for (let i = 0; i < 40 && h.shown(f); i++) {
      if (h.shown(f).who === "menu") { if (!picks.length) break; await h.choose(f, picks.shift()); } else await h.continueLine(f);
    }
  };
  await play({ stage: 0, tile: [2958, 3336, 2] }, talk(AMIK, [2957, 3336, 2], ["Yes."]));
  await play({ stage: 1, tile: [2958, 3336, 2] }, talk(AMIK, [2957, 3336, 2], []));
  const beside = [2997, 3373, 0];
  await play({ stage: 2 }, async (f) => { f.player.getInventory().add(new h.core.Item(995, 1), true); await talk(TIFFY, beside, ["Yes, let's go!"])(f); });
  await play({ stage: 3 }, talk(TIFFY, beside, []));
  await play({ stage: 1 }, async (f) => { await talk(TIFFY, beside, ["Yes, let's go!"])(f); h.ticks(f, 9); });
  const random = Math.random;
  t.after(() => { Math.random = random; });
  // Ms. Hynn's false statements, captive and buckets, then the other rooms.
  for (const [value, room] of [[0.41, ROOM.hynn], [0.61, ROOM.hynn], [0.81, ROOM.hynn], [0.61, ROOM.cheevers], [0.61, ROOM.kuam], [0.61, ROOM.spishyus], [0.61, ROOM.tinley]]) await play({}, async (f) => {
    Math.random = () => value;
    course().travel(f.player, orderFrom(room));
    h.ticks(f, 13);
    await finishChat(f);
    if (room === ROOM.tinley || room === ROOM.spishyus) {
      const [npc, tile] = room === ROOM.tinley ? [4683, [2476, 4958, 0]] : [h.core.NpcIdentifiers.SIR_SPISHYUS, [2488, 4972, 0]];
      await h.talk(f, h.spawn(f, npc, tile));
      await finishChat(f);
    }
    course().fail(f.player, [{ npc: 4686, text: course().failLine() }]);
    await finishChat(f);
    h.ticks(f, 9);
    await finishChat(f);
  });
  await play({}, async (f) => { course().travel(f.player, orderFrom(ROOM.table)); h.ticks(f, 60); });
  for (const count of [1, 4, 5]) await play({}, async (f) => {
    course().travel(f.player, orderFrom(ROOM.cheevers));
    h.ticks(f, 13);
    await finishChat(f);
    course().sayPassed(f.player, 4685, count);
    await finishChat(f);
  });
  for (const [line, head] of wanted) {
    assert.ok(seen.has(line), `never showed: ${line}`);
    assert.equal(seen.get(line), head, line);
  }
});

test("the quest starts as \"Sure thing Sir Amik, sign me up!\" is continued, with its message (6b87 t1162, e20a t4444, d616 t11556)", async () => {
  for (const moved of [false, true]) await each(async (t) => {
    const f = actor(t, { stage: 0, tile: [2958, 3336, 2] });
    const started = () => f.messages.filter(({ text }) => /^You've started a new quest: .*Recruitment Drive/.test(text)).length;
    await h.talk(f, h.spawn(f, AMIK, [2957, 3336, 2]));
    for (let i = 0; i < 40 && h.shown(f).text !== "Sure thing Sir Amik, sign me up!"; i++) {
      if (h.shown(f).who === "menu") await h.choose(f, "Yes.");
      else await h.continueLine(f);
      assert.deepEqual([varbit(f, 657), h.stage(f), started()], [0, 0, 0], h.shown(f)?.text);
    }
    h.ticks(f, 3);
    assert.deepEqual([varbit(f, 657), started()], [0, 0], "not yet");
    if (moved) f.player.moveTo(f.player.getLocation().clone());
    await send(f, { type: "dialogue_continue", widgetId: (217 << 16) | 5, childIndex: -1 });
    assert.deepEqual([varbit(f, 657), h.stage(f), started()], moved ? [0, 0, 0] : [1, 1, 1], `moved: ${moved}`);
    await finishChat(f);
    assert.equal(started(), moved ? 0 : 1, "once");
  });
});

test("the player steps into each room as its observer speaks (e20a, 6b87, 832a t4996-5631, cd56 t11853)", async () => {
  const STEPS = {
    spishyus: [[2490, 4972], [2489, 4972]], table: [[2460, 4979], [2459, 4979]], kuam: [[2455, 4964], [2456, 4964]], tinley: [[2471, 4956], [2472, 4956]],
    cheevers: [[2467, 4940], [2468, 4940]], hynn: [[2451, 4935], [2451, 4936]],
  };
  for (const [name, [landing, inside]] of Object.entries(STEPS)) await each(async (t) => {
    const f = actor(t);
    course().travel(f.player, orderFrom(ROOM[name]));
    h.ticks(f, 11);
    assert.deepEqual(at(f), landing, name);
    h.tick(f);
    assert.deepEqual(at(f), landing, `${name}: before the line`);
    h.tick(f);
    assert.deepEqual(at(f), inside, `${name}: with the line`);
    h.ticks(f, 3);
    assert.deepEqual(at(f), inside, name);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, name);
  });
});

test("a run that ends at Sir Spishyus' door: the fade 2 ticks after the doorway, Falador 3 later, his varbits until Sir Tiffy speaks (6b87 t1822-1831)", async (t) => {
  const f = await inRoom(t, orderFrom(ROOM.spishyus));
  lastRoom(f, ROOM.spishyus);
  course().passRoom(f.player, ROOM.spishyus);
  f.player.getPacketSender().sendVarbit(681, 1);
  f.player.setLocation(new h.core.Location(2472, 4972, 0));
  await send(f, { type: "object_option", id: 7274, x: 2472, y: 4972, clickType: 1 });
  for (let i = 0; i < 6 && at(f)[0] !== 2471; i++) h.tick(f);
  assert.deepEqual(at(f), [2471, 4972]);
  h.tick(f);
  assert.equal(f.faded, false, "1 tick after the doorway");
  assert.equal(varbit(f, 681), 1);
  h.tick(f);
  assert.equal(f.faded, true, "the fade at 2");
  h.ticks(f, 2);
  assert.deepEqual(at(f), [2471, 4972]);
  h.tick(f);
  assert.deepEqual(at(f), FALADOR, "Falador at 5");
  assert.equal(varbit(f, 681), 1, "kept until he speaks");
  h.ticks(f, 4);
  assert.equal(h.shown(f)?.text, "I believe I've managed to pass the tests!");
  assert.deepEqual(at(f), BESIDE_TIFFY, "a step to him with the line");
  assert.equal(varbit(f, 681), 0);
  assert.equal(varbit(f, 659), 1, "the rooms passed are kept");
});

test("the completion: the scroll's words, its sallet and jingle 154 (e20a t5092, 6b87 t1843)", async (t) => {
  const f = actor(t, { stage: 3 }), sent = [];
  const sender = f.player.getPacketSender();
  for (const name of ["sendJingle", "sendItemOnInterfaces", "sendInterfacePosition"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { sent.push([name, ...args]); return original(...args); };
  }
  await h.talk(f, h.spawn(f, TIFFY, [2997, 3373, 0]));
  await finishChat(f);
  h.ticks(f, 2);
  assert.equal(h.stage(f), 4);
  const text = f.calls.filter(({ name, args }) => name === "sendString" && args[1] >>> 16 === 153).map(({ args }) => args[0]);
  for (const line of ["You have passed the Recruitment Drive!", "1 Quest Point", "1,000 Prayer XP", "1,000 Herblore XP", "1,000 Agility XP", "3,000 coins", "Falador Respawn Point", "An Initiate Sallet"]) {
    assert.ok(text.includes(line), `${line} in ${JSON.stringify(text)}`);
  }
  assert.ok(sent.some(([name, id]) => name === "sendJingle" && id === 154), JSON.stringify(sent));
  assert.ok(sent.some(([name, , id, zoom]) => name === "sendItemOnInterfaces" && id === 5574 && zoom === 400));
  assert.ok(sent.some(([name, , x, y]) => name === "sendInterfacePosition" && x === 78 && y === 128));
  assert.equal(f.player.getInventory().getAmount(5574), 1, "the sallet");
  assert.equal(f.player.getInventory().getAmount(995), 3000);
});

const worn = (f, id) => f.player.getEquipment().getValidItems().some((item) => item.getId() === id);

test("the cargo is worn a tick after its sound (832a t5420-5421)", async (t) => {
  const f = await inRoom(t, orderFrom(ROOM.spishyus)), sounds = [];
  const sender = f.player.getPacketSender(), play = sender.sendSound.bind(sender);
  sender.sendSound = (id, ...rest) => { sounds.push({ tick: f.tick, id }); return play(id, ...rest); };
  f.player.setLocation(new h.core.Location(2487, 4973, 0));
  await send(f, { type: "object_option", id: 7279, x: 2487, y: 4974, clickType: 1 });
  for (let i = 0; i < 6 && !sounds.length; i++) h.tick(f);
  assert.deepEqual(sounds.map(({ id }) => id), [355]);
  assert.equal(varbit(f, 670), 1, "initiated with the sound");
  assert.equal(varbit(f, 682), 0, "still on its pile");
  assert.equal(worn(f, 5609), false);
  h.tick(f);
  assert.equal(varbit(f, 682), 1);
  assert.equal(worn(f, 5609), true, "worn");
});

/** Opens Sir Ren's lock at the door. */
async function openLock(f) {
  await send(f, { type: "object_option", id: 7323, x: 2446, y: 4956, clickType: 1 });
  for (let i = 0; i < 14 && f.player.getInterfaceId() !== 285; i++) h.tick(f);
  assert.equal(f.player.getInterfaceId(), 285, "the lock");
}

test("Sir Ren's lock does not answer a player who is dying or teleporting, however the click comes (ours)", async () => {
  // The server drops most of their clicks before the quest hears them: these go straight to it.
  const press = (f, child) => h.PM.emitInterfaceActionClick({ player: f.player, buttonId: (285 << 16) | child, action: 1, groupId: 285, childId: child, handled: false });
  const LEAVING = { nothing: () => {}, "a death": (f) => f.player.setHitpoints(0), "a teleport": (f) => { f.player.isTeleportingReturn = () => true; } };
  for (const [name, leave] of Object.entries(LEAVING)) await each(async (t) => {
    const f = await inRoom(t, orderFrom(ROOM.ren)), room = Drive.instance.rooms.ren.state(f.player);
    await openLock(f);
    leave(f);
    for (const child of [47, 52, 56]) press(f, child);
    const answered = name === "nothing";
    assert.deepEqual(room.letters, answered ? [25, 0, 1, 0] : [0, 0, 0, 0], name);
    assert.equal(f.messages.some(({ text }) => /failed to solve/.test(text)), answered, name);
  });
});

test("a cargo stays on its pile when the player walks off, or is moved, on the tick of its sound (ours)", async () => {
  const walk = (f) => send(f, { type: "move", worldX: 2487, worldY: 4971, modifierFlags: 0 });
  const LEAVES = { "a walk": walk, "a walk back": async (f) => { await walk(f); await send(f, { type: "move", worldX: 2487, worldY: 4973, modifierFlags: 0 }); }, "a step": (f) => f.player.setLocation(new h.core.Location(2487, 4972, 0)) };
  for (const [name, leave] of Object.entries(LEAVES)) await each(async (t) => {
    const f = await inRoom(t, orderFrom(ROOM.spishyus));
    f.player.setLocation(new h.core.Location(2487, 4973, 0));
    await send(f, { type: "object_option", id: 7279, x: 2487, y: 4974, clickType: 1 });
    for (let i = 0; i < 6 && varbit(f, 670) === 0; i++) h.tick(f);
    assert.equal(varbit(f, 670), 1, name);
    await leave(f);
    h.ticks(f, 4);
    assert.deepEqual([varbit(f, 682), worn(f, 5609)], [0, false], name);
    assert.equal(Drive.instance.rooms.spishyus.rooms.get(f.player).where.chicken, "left", name);
  });
});

test("the bridge is not crossed while a cargo is being lifted (ours)", async (t) => {
  const f = await inRoom(t, orderFrom(ROOM.spishyus));
  f.player.getInventory().resetItems();
  const room = Drive.instance.rooms.spishyus.rooms.get(f.player);
  f.player.setLocation(new h.core.Location(2484, 4972, 0));
  room.lifting = { from: f.player.getLocation().clone() };
  await send(f, { type: "object_option", id: 7286, x: 2483, y: 4972, clickType: 1 });
  room.lifting = { from: f.player.getLocation().clone() }; // the click's own route puts it down
  h.ticks(f, 4);
  assert.equal(room.crossing, false);
  assert.equal(at(f)[0], 2484);
  room.lifting = null;
  await send(f, { type: "object_option", id: 7286, x: 2483, y: 4972, clickType: 1 });
  h.ticks(f, 2);
  assert.equal(room.crossing, true);
});

test("Sir Ren's lock answers only while it is open, and leaves any other window alone (ours)", async (t) => {
  const f = await inRoom(t, orderFrom(ROOM.ren)), sender = f.player.getPacketSender();
  const room = Drive.instance.rooms.ren.state(f.player), press = (child) => send(f, { type: "widget_action", widgetId: (285 << 16) | child, groupId: 285, childId: child, buttonNum: 1, slot: -1, itemId: -1 });
  room.letters = [0, 0, 0, 0];
  sender.sendInterface(12);
  for (const child of [47, 56]) {
    await press(child);
    h.tick(f);
    assert.equal(f.player.getInterfaceId(), 12, `285:${child}`);
    assert.deepEqual(room.letters, [0, 0, 0, 0]);
    assert.equal(course().run(f.player).phase, "room");
  }
  assert.ok(!f.messages.some(({ text }) => /failed to solve/.test(text)));
  sender.sendInterfaceRemoval();
  await openLock(f);
  // Open, but its player is being moved: it is over, also once the move is.
  f.player.setForceMovement(new h.core.ForceMovement(f.player.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 30, 0, -1));
  for (const child of [47, 48, 49, 50, 51, 52, 53, 54, 56]) await press(child);
  f.player.setForceMovement(null);
  for (const child of [47, 56]) await press(child);
  assert.deepEqual(room.letters, [0, 0, 0, 0]);
  assert.deepEqual([f.player.getInterfaceId(), course().run(f.player).phase], [-1, "room"]);
  h.tick(f);
  await openLock(f);
  await press(47);
  assert.deepEqual(room.letters, [25, 0, 0, 0]);
  await press(56);
  assert.notEqual(f.player.getInterfaceId(), 285);
  assert.equal(course().run(f.player).phase, "failing");
});

test("the bridge holds the player to the tenth tick: a click up to then does nothing (413f t984-1017, 832a t5550-5569)", async () => {
  for (const [after, off] of [[7, false], [8, false], [9, false], [10, false], [11, true]]) await each(async (t) => {
    const f = await inRoom(t, orderFrom(ROOM.spishyus));
    // The fixture's runes would be too much beside a 5 kg cargo; nobody brings any in here.
    f.player.getInventory().resetItems();
    const room = Drive.instance.rooms.spishyus.rooms.get(f.player);
    room.where = { fox: "right", chicken: "worn", grain: "right" };
    f.player.getEquipment().setItem(5, new h.core.Item(5609, 1));
    f.player.setLocation(new h.core.Location(2484, 4972, 0));
    await send(f, { type: "object_option", id: 7286, x: 2483, y: 4972, clickType: 1 });
    const crossing = () => f.messages.find(({ text }) => text === "You carefully walk across the rickety bridge...");
    for (let i = 0; i < 6 && !crossing(); i++) h.tick(f);
    const start = f.tick;
    assert.equal(at(f)[0], 2483, "the first tile with the message");
    h.ticks(f, after);
    if (after === 7) assert.equal(at(f)[0], 2476, "the last tile at 7");
    await send(f, { type: "widget_action", widgetId: (387 << 16) | 20, groupId: 387, childId: 20, buttonNum: 1, slot: 0, itemId: 5609 });
    assert.equal(!worn(f, 5609), off, `taken off ${f.tick - start} ticks on`);
  });
});

test("both vials poured on the spade play 2259 (e20a t4724 and t4742)", async (t) => {
  const f = await inRoom(t, orderFrom(ROOM.cheevers));
  f.player.getPacketSender().sendVarbit(686, 1);
  f.player.setLocation(new h.core.Location(2476, 4940, 0));
  for (const id of [5577, 5582]) {
    f.player.getInventory().add(new h.core.Item(id, 1), true);
    const before = f.animations.length;
    await send(f, { type: "item_on_object", objectId: 7342, x: 2477, y: 4940, itemId: id, slot: f.player.getInventory().getSlotForItemId(id), widgetId: 149 << 16 });
    h.ticks(f, 4);
    assert.ok(f.animations.slice(before).some((animation) => animation.id === 2259), `${id}: ${JSON.stringify(f.animations.slice(before))}`);
  }
});

test("Sir Ren's held failure line stays up whatever is clicked, and the test is lost all the same", async () => {
  for (const [name, click] of Object.entries(CLICKS)) for (const ticks of [0, 1, 2]) await each(async (t) => {
    const f = await inRoom(t, orderFrom(ROOM.ren));
    course().fail(f.player, [{ npc: 4684, text: "It's sad to say, this test beat you. I'll send you to Tiffy, what to do?" }], { heldTicks: 3 });
    h.ticks(f, ticks);
    const own = box(f), what = `${name}, ${ticks} ticks on`;
    assert.equal(own[0], 231, what);
    await click(f);
    assert.deepEqual(box(f), own, what);
    h.ticks(f, 10);
    assert.equal(course().run(f.player), null, what);
    assert.ok(Math.abs(at(f)[0] - FALADOR[0]) <= 1, `${what}: at ${at(f)}`);
  });
});

/** In Miss Cheevers' room with `free` slots left, the rest filled with metal spades. */
async function packed(t, free, items = []) {
  const f = await inRoom(t, orderFrom(ROOM.cheevers)), inventory = f.player.getInventory();
  inventory.resetItems();
  for (const id of items) inventory.add(new h.core.Item(id, 1), false);
  while (inventory.getFreeSlots() > free) inventory.add(new h.core.Item(5587, 1), false);
  inventory.refreshItems();
  f.full = () => f.messages.filter(({ text }) => text === "You don't have enough inventory space.").length;
  f.drop = () => inventory.deleteAtSlot(inventory.getItems().findIndex((item) => item.getId() === 5587), 1, true);
  f.click = async (id, [x, y], wait = 14) => { await send(f, { type: "object_option", id, x, y, clickType: 1 }); h.ticks(f, wait); };
  f.use = (a, b) => send(f, { type: "inventory_use_on", itemId: a, slot: inventory.getSlotForItemId(a), target: { kind: "inventory", id: b, slot: inventory.getSlotForItemId(b) } });
  return f;
}
const count = (f, id) => f.player.getInventory().getAmount(id);
const place = (id) => {
  for (const list of h.core.MapObjects.mapObjects.values()) for (const object of list) {
    const tile = object.getLocation();
    if (object.getId() === id && tile.getX() >= 2466 && tile.getX() <= 2480 && tile.getY() >= 4935 && tile.getY() <= 4948) return [tile.getX(), tile.getY()];
  }
  return assert.fail(`no ${id} in the room`);
};

test("a full pack: a bookshelf and a crate keep what they hide (ours)", async () => {
  for (const [id, item] of [[7329, 5605], [7348, 5601]]) await each(async (t) => {
    const f = await packed(t, 0);
    await f.click(id, place(id));
    assert.deepEqual([f.full(), count(f, item)], [1, 0], `${id}`);
    f.drop();
    await f.click(id, place(id));
    assert.deepEqual([f.full(), count(f, item)], [1, 1], `${id}: still there to find`);
  });
});

test("a full pack: the open chest keeps the shears (ours)", async (t) => {
  const f = await packed(t, 0);
  await f.click(7350, [2477, 4942]);
  await f.click(7351, [2477, 4942]);
  assert.deepEqual([f.full(), count(f, 5603)], [1, 0]);
  f.drop();
  await f.click(7351, [2477, 4942]);
  assert.deepEqual([f.full(), count(f, 5603)], [1, 1]);
});

test("a pack too full for a shelf's vials: none is taken (ours)", async () => {
  const SHELVES = [
    { id: 7334, free: 0, pick: "YES", varbits: [673], items: [5577] },
    { id: 7333, free: 1, pick: "Take both vials.", varbits: [671, 672], items: [5578, 5582] },
    { id: 7340, free: 1, pick: "Take two vials", varbits: [679], items: [5582] },
  ];
  for (const { id, free: slots, pick, varbits, items } of SHELVES) await each(async (t) => {
    const f = await packed(t, slots);
    const take = async () => {
      await f.click(id, place(id));
      await h.continueLine(f);
      await h.choose(f, pick);
    };
    await take();
    assert.equal(f.full(), 1, `${id}`);
    assert.deepEqual(varbits.map((v) => varbit(f, v)), varbits.map(() => 0), `${id}: still on the shelf`);
    assert.deepEqual(items.map((item) => count(f, item)), items.map(() => 0), `${id}`);
    f.drop();
    await take();
    assert.equal(f.full(), 1, `${id}`);
    assert.ok(varbits.every((v) => varbit(f, v) > 0) && items.every((item) => count(f, item) > 0), `${id}: taken`);
  });
});

test("a full pack: the key stays in the tin with every tool (ours)", async () => {
  for (const tool of [5605, 5601, 5602]) await each(async (t) => {
    const f = await packed(t, 0, [tool, 5598]);
    await f.use(tool, 5598);
    assert.deepEqual([f.full(), count(f, 5598), count(f, 5585), varbit(f, 664)], [1, 1, 0, 0], `${tool}`);
    f.drop();
    await f.use(tool, 5598);
    assert.deepEqual([f.full(), count(f, 5598), count(f, 5585), count(f, 5594), varbit(f, 664)], [1, 0, 1, 1, 1], `${tool}`);
  });
});

test("a full pack: the burner is refused on the click (ours)", async (t) => {
  const f = await packed(t, 0, [5586]);
  f.player.setLocation(new h.core.Location(2472, 4939, 0));
  const [x, y] = place(7332);
  await send(f, { type: "item_on_object", objectId: 7332, x, y, itemId: 5586, slot: f.player.getInventory().getSlotForItemId(5586), widgetId: 149 << 16 });
  h.ticks(f, 5);
  assert.equal(f.full(), 1);
  assert.ok(!f.messages.some(({ text }) => /burn the wooden handle/.test(text)), "nothing is begun");
  assert.deepEqual([count(f, 5586), count(f, 592)], [1, 0]);
});

test("the last free slot goes to a search begun before the burner: the spade keeps its handle (ours)", async (t) => {
  const f = await packed(t, 1, [5586]);
  f.player.setLocation(new h.core.Location(2468, 4938, 0));
  await send(f, { type: "object_option", id: 7329, x: 2468, y: 4937, clickType: 1 });
  for (let i = 0; i < 6 && !f.messages.some(({ text }) => /search the bookshelves/.test(text)); i++) h.tick(f);
  // Beside the burner in time for both to end on one tick.
  f.player.getMovementQueue().reset();
  f.player.setLocation(new h.core.Location(2472, 4939, 0));
  const [x, y] = place(7332);
  await send(f, { type: "item_on_object", objectId: 7332, x, y, itemId: 5586, slot: f.player.getInventory().getSlotForItemId(5586), widgetId: 149 << 16 });
  h.ticks(f, 5);
  assert.ok(f.messages.some(({ text }) => /burn the wooden handle/.test(text)), JSON.stringify(f.messages.slice(-4)));
  assert.deepEqual([count(f, 5605), count(f, 5586), count(f, 592), f.full()], [1, 1, 0, 1]);
});
