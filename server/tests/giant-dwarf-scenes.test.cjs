// Run after `yarn build`: node --test tests/giant-dwarf-scenes.test.cjs
// The Giant Dwarf's held scenes against rsprox.com 8017ab2242fd47ef8478bff7deebbb86 and
// 598f5cc8f41148bda65c723b8fa1995b (rev 243 and 241): their ticks, and every way out of them.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./between-a-rock-harness.cjs");
const { NPC, ITEM, BY, CLOTHES_AGAIN, stage, count, attr, held, varbit, shows, actor, talkTo, go } = require("./giant-dwarf-harness.cjs");

before(h.boot);
after(h.shutdown);

const calls = (f, name, from) => h.callsNamed(f, name, from).map(({ tick, args }) => [tick - from, ...args]);
const fades = (f, from) => h.callsNamed(f, "mountSubInterface", from).filter(({ args }) => args[1] === 174)
  .map(({ tick, args }) => [tick - from, args[3].postScripts[0].args[1] === 255 ? "out" : "in"]);
const fadeUp = (f) => f.player.getPacketSender().getSubInterfaceAt((161 << 16) | 1)?.groupId === 174;
const busy = (f, from) => calls(f, "sendVarbit", from).filter(([, id]) => id === 12393).map(([at, , on]) => [at, on]);

/** Each held scene: how it is reached (up to the click that starts it), and what must not have happened if it is left. */
const SCENES = {
  climb: {
    setup: { at: BY.ladder, attributes: { librarian: true, clothes: 1 } },
    start: (f) => h.objectOption(f, 6092, [2859, 10228]),
    ticks: 8, done: (f) => count(f, ITEM.BOOK) === 1,
  },
  fuel: {
    setup: { at: BY.vermundi, items: [ITEM.COAL, ITEM.LOGS], attributes: { clothes: 2 } },
    async start(f) {
      await f.connection.dispatch([{ type: "item_on_object", objectId: 6080, x: 2885, y: 10188, itemId: ITEM.COAL, slot: 0, widgetId: h.core.Inventory.INTERFACE_ID }]);
      for (let i = 0; i < 10 && !held(f); i++) h.tick(f);
      assert.ok(held(f));
    },
    ticks: 2, done: (f) => attr(f, "machine") === 1 || count(f, ITEM.COAL) === 0 || count(f, ITEM.LOGS) === 0,
  },
  spin: {
    setup: { at: BY.vermundi, items: [[ITEM.COINS, 200]], attributes: { clothes: 2, machine: 2, "book-given": true } },
    async start(f) {
      await talkTo(f, NPC.VERMUNDI);
      await go(f, CLOTHES_AGAIN, "I'll pay.");
    },
    ticks: 14, done: (f) => count(f, ITEM.CLOTHES) === 1 || count(f, ITEM.COINS) !== 200 || !!shows(f)?.startsWith("There we go!"),
  },
  repair: {
    setup: { at: BY.thurgo, items: [ITEM.AXE_SAPPHIRES, ITEM.IRON_BAR], attributes: { "axe-started": true, pie: true } },
    async start(f) {
      await talkTo(f, NPC.THURGO);
      await go(f, "Can you repair that axe now?");
    },
    ticks: 5, done: (f) => count(f, ITEM.AXE_RESTORED) === 1 || count(f, ITEM.IRON_BAR) === 0,
  },
  meeting: {
    setup: { at: BY.veldaban, stage: 40, attributes: { company: 3, joined: true, points: 104 } },
    async start(f) {
      await talkTo(f, NPC.VELDABAN);
      await go(f, "I'm ready.", "I do NOT want to attend, I don't have time to waste.", "I just have a lot of smithing to do today, I can't attend.");
    },
    ticks: 5, done: (f) => stage(f) === 50,
  },
};

async function begin(t, name) {
  const f = actor(t, SCENES[name].setup);
  await SCENES[name].start(f);
  return f;
}

test("the scenes' ticks, fades, cameras and sounds are the recorded ones", async (t) => {
  const climb = await begin(t, "climb");
  h.ticks(climb, 3);
  const up = climb.animations.find(({ id }) => id === 2146).tick - 2;
  h.ticks(climb, 12);
  assert.equal(shows(climb).startsWith("You dust off the book"), true);
  assert.equal(climb.said.at(-1).tick - up, 8, "t1032-t1040");
  assert.deepEqual(h.xy(climb.player.getLocation()), BY.ladder);

  const spin = await begin(t, "spin");
  h.ticks(spin, 2);
  const at = h.callsNamed(spin, "sendCameraMoveTo")[0].tick;
  h.ticks(spin, 16);
  assert.deepEqual(calls(spin, "sendCameraMoveTo", at).map((c) => c.slice(0, 4)), [[0, 2889, 10189, 300]]);
  assert.deepEqual(calls(spin, "sendCameraLookAt", at).map((c) => c.slice(0, 4)), [[0, 2888, 10189, 250]]);
  assert.deepEqual(calls(spin, "sendSound", at).map(([tick, id]) => [tick, id]), [[0, 1139]]);
  assert.deepEqual(calls(spin, "sendCameraReset", at), [[13]], "t1205-t1218");
  assert.equal(spin.said.at(-1).text, "There we go! And look how beautiful these clothes look!");
  assert.equal(count(spin, ITEM.CLOTHES), 0, "only on the Continue");
  assert.equal(held(spin), false);

  const repair = await begin(t, "repair");
  const dark = h.callsNamed(repair, "mountSubInterface").find(({ args }) => args[1] === 174).tick;
  h.ticks(repair, 10);
  assert.deepEqual(fades(repair, dark), [[0, "out"], [5, "in"]], "t1857, t1862");
  assert.deepEqual(busy(repair, dark), [[1, 1], [5, 0]]);
  assert.equal(shows(repair).startsWith("Here you go"), true);
  assert.equal(fadeUp(repair), false);
  assert.equal(varbit(repair, 2781), 1);

  const statue = actor(t, { at: BY.blasidar, attributes: { model: 7 } });
  await talkTo(statue, NPC.BLASIDAR);
  await go(statue);
  const out = h.callsNamed(statue, "mountSubInterface").find(({ args }) => args[1] === 174).tick;
  assert.equal(stage(statue), 30);
  assert.equal(varbit(statue, 575), 0);
  h.ticks(statue, 21 - (statue.tick - out));
  assert.equal(held(statue), true);
  h.ticks(statue, 1);
  assert.equal(held(statue), false);
  assert.deepEqual(fades(statue, out), [[0, "out"], [4, "in"], [14, "out"], [18, "in"]], "t1948, t1952, t1962, t1966");
  assert.deepEqual(calls(statue, "sendCameraMoveTo", out).map((c) => c.slice(0, 4)), [[4, 2888, 10176, 780]]);
  assert.deepEqual(calls(statue, "sendCameraLookAt", out).map((c) => c.slice(0, 4)), [[4, 2880, 10178, 555]]);
  assert.deepEqual(calls(statue, "sendCameraReset", out), [[18]]);
  assert.deepEqual(busy(statue, out), [[1, 1], [22, 0]]);
  assert.equal(fadeUp(statue), false);

  const meeting = await begin(t, "meeting");
  const leaves = h.callsNamed(meeting, "mountSubInterface").find(({ args }) => args[1] === 174).tick;
  h.ticks(meeting, 4 - (meeting.tick - leaves));
  assert.deepEqual([count(meeting, ITEM.NOTES), stage(meeting)], [1, 40], "the minutes first (598f5cc8 t9075)");
  h.ticks(meeting, 1);
  assert.equal(stage(meeting), 50, "t9076");
  assert.deepEqual(fades(meeting, leaves), [[0, "out"], [4, "in"]]);
  assert.ok(meeting.messages.some(({ text }) => /unlocked a new music track.*The Consortium/.test(text)));
});

const EXITS = {
  death: (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  teleport: (f) => f.player.moveTo(new h.core.Location(...BY.away)),
  "the same tile": (f) => f.player.moveTo(f.player.getLocation().clone()),
  logout: (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }),
};

test("a scene left by a death, a teleport, a move or a logout does nothing more and lets go", async (t) => {
  for (const [name, scene] of Object.entries(SCENES)) {
    for (const [exit, leave] of Object.entries(EXITS)) {
      for (let wait = 0; wait < scene.ticks - 1; wait += name === "spin" ? 4 : 2) {
        const f = await begin(t, name);
        h.ticks(f, wait);
        if (scene.done(f)) break; // the climb has the book from its sixth tick on
        leave(f);
        h.ticks(f, 20);
        const label = `${name}, ${exit}, ${wait}`;
        assert.equal(scene.done(f), false, label);
        assert.equal(fadeUp(f), false, `${label}: the screen is clear`);
        if (exit !== "death") assert.equal(held(f), false, `${label}: free to walk`);
        const cameras = h.callsNamed(f, "sendCameraMoveTo").length;
        if (cameras && exit !== "logout") assert.ok(h.callsNamed(f, "sendCameraReset").length >= cameras, `${label}: the camera is back`);
      }
    }
  }
});

test("Escape, the run orb and a walk do not break a scene, and it still ends", async (t) => {
  for (const [name, scene] of Object.entries(SCENES)) {
    for (const packet of [{ type: "interface_close" }, { type: "varp_transmit", varpId: 173, value: 1 }, { type: "move", x: 2890, y: 10180, ctrl: false }]) {
      const f = await begin(t, name), from = h.xy(f.player.getLocation());
      await f.connection.dispatch([packet]);
      h.ticks(f, scene.ticks + 2);
      assert.equal(scene.done(f), true, `${name}, ${packet.type}`);
      assert.deepEqual(h.xy(f.player.getLocation()), from, `${name}, ${packet.type}`);
    }
  }
});

test("Vermundi speaks three ticks after she is handed the book", async (t) => {
  const f = actor(t, { at: BY.vermundi, items: [ITEM.BOOK], attributes: { clothes: 1, librarian: true } });
  await talkTo(f, NPC.VERMUNDI);
  await go(f, CLOTHES_AGAIN);
  const line = f.said.find(({ text }) => text.startsWith("Yes, I have a book"));
  await h.until(f, "Oh, I see, I see!");
  assert.equal(f.said.at(-1).tick - line.tick, 4, "a Continue and three ticks (8017ab22 t1116-t1119, 598f5cc8 t6843-t6846)");
});

test("the fuel comes from the slot that was used, and only if it is still there", async (t) => {
  const f = actor(t, { at: BY.vermundi, items: [ITEM.COAL, ITEM.LOGS, ITEM.LOGS], attributes: { clothes: 2 } });
  const pack = f.player.getInventory();
  await f.connection.dispatch([{ type: "item_on_object", objectId: 6080, x: 2885, y: 10188, itemId: ITEM.LOGS, slot: 2, widgetId: h.core.Inventory.INTERFACE_ID }]);
  h.ticks(f, 12);
  assert.deepEqual([0, 1, 2].map((slot) => pack.getItems()[slot]?.getId() ?? -1), [-1, ITEM.LOGS, -1]);
  const gone = actor(t, { at: BY.vermundi, items: [ITEM.COAL, ITEM.LOGS], attributes: { clothes: 2 } });
  await gone.connection.dispatch([{ type: "item_on_object", objectId: 6080, x: 2885, y: 10188, itemId: ITEM.COAL, slot: 0, widgetId: h.core.Inventory.INTERFACE_ID }]);
  for (let i = 0; i < 10 && !held(gone); i++) h.tick(gone);
  assert.equal(held(gone), true, "it is going in");
  gone.player.getInventory().deleteNumber(ITEM.COAL, 1);
  h.ticks(gone, 5);
  assert.deepEqual([count(gone, ITEM.LOGS), attr(gone, "machine")], [1, undefined]);
});

test("Thurgo eats his pie over three boxes, the first two going on by themselves", async (t) => {
  const f = actor(t, { at: BY.thurgo, items: [ITEM.AXE, ITEM.PIE], attributes: { "axe-started": true } });
  await talkTo(f, NPC.THURGO);
  await h.until(f, "Would you like a redberry pie?");
  await h.choose(f, "Would you like a redberry pie?");
  await h.until(f, "I'd never say no");
  await h.continueLine(f);
  h.ticks(f, 12);
  const words = (args) => args.find((arg) => String(arg).startsWith("You hand over the pie"));
  const boxes = f.calls.filter(({ args }) => words(args)).map(({ tick, args }) => [tick, words(args).replaceAll("<br>", " ").replace(/ +/g, " ").trim()]);
  const from = boxes[0][0];
  assert.deepEqual(boxes.map(([tick, text]) => [tick - from, text]), [
    [0, "You hand over the pie."],
    [3, "You hand over the pie. Thurgo eats the pie."],
    [9, "You hand over the pie. Thurgo eats the pie. Thurgo pats his stomach."],
  ], "8017ab22 t1787, t1790, t1796");
  assert.deepEqual(calls(f, "sendSound", from).filter(([, id]) => id === 2393).map(([tick]) => tick), [3]);
});

async function filling(t) {
  const f = await begin(t, "fuel");
  for (let i = 0; i < 10 && !held(f); i++) h.tick(f);
  assert.ok(held(f));
  return f;
}

for (const type of ["NORMAL", "TELE_TAB", "TELE_SCROLL", "ANCIENT", "LUNAR", "ARCEUUS", "LEVER", "LADDER_UP", "LADDER_DOWN", "PURO_PURO"]) {
  test(type + " takes over before the fuel is consumed", async (t) => {
    const f = await filling(t);
    h.core.TeleportHandler.teleport(f.player, new h.core.Location(...BY.away), h.core.TeleportType[type], false);
    h.ticks(f, 16);
    assert.equal(SCENES.fuel.done(f), false);
    assert.equal(held(f), false);
    assert.deepEqual(h.xy(f.player.getLocation()), BY.away);
    assert.equal(f.player.getPacketSender().getVarbit(12393), 0);
  });
}

test("a cancelled forced step, obstacle or replacement fuel stops the fill", async (t) => {
  const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
  for (const interrupt of [
    p => new h.core.ForceMovementTask(p, 3, new h.core.ForceMovement(p.getLocation().clone(), new h.core.Location(1, 0), 0, 30, 1, 819)).stop(),
    p => runner.run({ player: p }, [{ wait: 4 }]),
    ...[ITEM.COAL, ITEM.LOGS].map(id => p => {
      const inv = p.getInventory();
      inv.setItem(inv.getSlotForItemId(id), new h.core.Item(id, 1));
    }),
  ]) {
    const f = await filling(t);
    interrupt(f.player);
    h.ticks(f, 8);
    assert.equal(SCENES.fuel.done(f), false);
    assert.equal(held(f), false);
  }
});

test("the machine leaves newer movement, busy, minimap, camera, overlay and music holds intact", async (t) => {
  const f = await begin(t, "spin"), p = f.player, sender = p.getPacketSender();
  h.ticks(f, 2);
  assert.ok(h.callsNamed(f, "sendCameraMoveTo").length);
  p.getMovementQueue().setBlockMovement(true);
  sender.sendVarbit(12393, 1).sendVarbit(6719, 2);
  sender.sendCameraMoveTo(2886, 10188, 300, { rate: 232, rate2: 232 });
  const current = sender.watchCamera(), busy = sender.getBusyWrites(), map = sender.getMinimapStateWrites();
  const overlay = sender.mountSubInterface((161 << 16) | 1, 174, 1);
  p.setAttribute("music:hold", true);
  h.ticks(f, 20);
  assert.ok(current());
  assert.equal(sender.getBusyWrites(), busy);
  assert.equal(sender.getMinimapStateWrites(), map);
  assert.equal(sender.getSubInterfaceAt((161 << 16) | 1), overlay);
  assert.equal(p.getAttribute("music:hold"), true);
  assert.ok(held(f));
  assert.equal(SCENES.spin.done(f), false);
});

test("a queued logout ends the fuel scene before World removes its player", async (t) => {
  const f = await filling(t);
  f.player.requestLogout();
  assert.ok(f.player.isLeavingWorld());
  h.core.World.process();
  h.ticks(f, 3);
  assert.equal(SCENES.fuel.done(f), false);
});

test("a refused shutdown save preserves the live fill until the world resumes", async (t) => {
  const f = await filling(t);
  const { Server } = require("../dist/Server");
  const saves = require("../dist/game/GameConstants").GameConstants.PLAYER_PERSISTENCE;
  const exit = t.mock.method(process, "exit", () => {});
  const refused = t.mock.method(saves, "refusedAtShutdown", () => Promise.reject(new Error("write failed")));
  const error = console.error;
  t.mock.method(console, "error", (...args) => {
    if (!String(args[0]).startsWith("[shutdown] Persistence failed")) error(...args);
  });
  await Server.gracefulShutdown("test");
  assert.deepEqual([refused.mock.callCount(), exit.mock.callCount(), Server.isShuttingDown()], [1, 0, false]);
  assert.equal(held(f), true);
  h.ticks(f, 3);
  assert.equal(attr(f, "machine"), 1);
  assert.equal(held(f), false);
});

for (const type of ["dialogue_continue", "widget_action"]) {
  test(type + " after a Continue in the same tick: the next NPC line, and never another kind of box", async (t) => {
    const f = actor(t, { stage: 10, at: BY.blasidar });
    await talkTo(f, NPC.BLASIDAR);
    await h.until(f, "But come to think of it");
    const widgetId = (231 << 16) | 5;
    const next = { type: "dialogue_continue", widgetId, childIndex: -1 };
    const second = type === "dialogue_continue" ? { ...next } : {
      type, widgetId, groupId: 231, childId: 5, buttonNum: 1, opId: 1, slot: -1, itemId: -1,
    };
    await f.connection.dispatch([next, second]);
    h.tick(f);
    // Live counts both Continues: rsprox.net 4283 t1414-t1415, 806 t57-t59. The server itself takes a widget_action only for the box it was on.
    assert.match(shows(f), type === "dialogue_continue" ? /^Ehm, right, okay/ : /^Yes, you will do just fine/);
    const own = (packet) => packet.type === "dialogue_continue" ? { ...packet, widgetId: (217 << 16) | 5 } : { ...packet, widgetId: (217 << 16) | 5, groupId: 217 };
    await h.until(f, "So what did you need doing?");
    await f.connection.dispatch([own(next), own(second)]);
    h.tick(f);
    assert.match(shows(f), /^Well, see\.\.\./, "the second was for the player's line, and the sculptor has the next");
  });
}

for (const tick of [0, 1, 7]) {
  test(`ladder animation ${tick ? "replaced at tick " + tick : "resets on descent"}`, async (t) => {
    const f = await begin(t, "climb");
    h.ticks(f, tick);
    if (tick) f.player.performAnimation(new h.core.Animation(881));
    const generation = f.player.getAnimationGeneration();
    h.ticks(f, 8 - tick);
    assert.equal(f.animations.at(-1).id, tick ? 881 : -1);
    if (tick) assert.equal(f.player.getAnimationGeneration(), generation);
    assert.equal(count(f, ITEM.BOOK), 1);
  });
}

for (const place of ["ground", "bank", "carried", "lost"]) {
  test(`interrupted skip with minutes ${place} finishes once`, async (t) => {
    const f = actor(t, SCENES.meeting.setup), bag = f.player.getInventory();
    if (place === "ground") while (bag.getFreeSlots()) bag.adds(1205, 1);
    const piles = () => h.core.ItemOnGroundManager.ownedBy(f.player.getUsername())
      .filter(item => item.getItem().getId() === ITEM.NOTES && !item.isPendingRemoval());
    t.after(() => {
      for (const pile of piles()) h.core.ItemOnGroundManager.deregister(pile);
      h.core.ItemOnGroundManager.process();
    });
    const skip = async () => {
      f.calls.length = 0;
      await SCENES.meeting.start(f);
      const start = h.callsNamed(f, "mountSubInterface").find(({ args }) => args[1] === 174).tick;
      h.ticks(f, start + 4 - f.tick);
      assert.equal(stage(f), 40);
    };
    await skip();
    assert.equal(piles().length + count(f, ITEM.NOTES), 1);
    f.player.moveTo(f.player.getLocation().clone());
    h.ticks(f, 6);
    assert.equal(stage(f), 40);
    if (place === "bank" || place === "lost") bag.deleteNumber(ITEM.NOTES, 1);
    if (place === "bank") f.player.getBank(0).adds(ITEM.NOTES, 1);
    await skip();
    h.ticks(f, 8);
    assert.equal(stage(f), 50);
    assert.equal(h.callsNamed(f, "sendJingle").filter(({ args }) => args[0] === 152).length, 1);
    assert.deepEqual([piles().length, f.player.getBank(0).getAmount(ITEM.NOTES), count(f, ITEM.NOTES)],
      [Number(place === "ground"), Number(place === "bank"), Number(place === "carried" || place === "lost")]);
  });
}

for (const wait of [0, 1]) test(`a logout or a stop ${wait} ticks into the way back saves the player in Keldagrim`, async (t) => {
  const back = async () => {
    const f = actor(t, SCENES.repair.setup);
    await SCENES.repair.start(f);
    await h.until(f, "Here you go");
    await go(f, "Return to Keldagrim immediately.");
    h.ticks(f, wait);
    assert.deepEqual(h.xy(f.player.getLocation()), BY.thurgo);
    return f;
  };
  const saved = await h.logoutAndReload(t, await back());
  assert.deepEqual(h.xy(saved.player.getLocation()), [2906, 10202, 0]);

  const f = await back();
  h.PM.emitServerShutdown({});
  assert.deepEqual(h.xy(f.player.getLocation()), [2906, 10202, 0]);
  h.ticks(f, 10); // called off
  assert.deepEqual([h.xy(f.player.getLocation()), held(f), fadeUp(f)], [[2906, 10202, 0], false, false]);
});

test("a stop called from a tick of the way back saves the player in Keldagrim", async (t) => {
  const { Server } = require("../dist/Server");
  t.mock.method(process, "exit", () => {});
  for (const method of ["error", "info"]) t.mock.method(console, method, () => {});
  const f = actor(t, SCENES.repair.setup);
  await SCENES.repair.start(f);
  await h.until(f, "Here you go");
  await go(f, "Return to Keldagrim immediately.");
  let saved = null;
  const stop = Server.gracefulShutdown("test", "exit", { afterPersist() { saved = h.xy(f.player.getLocation()); throw new Error("called off"); } });
  h.tick(f); // the tick it was called from is finished first
  await stop;
  assert.deepEqual(saved, [2906, 10202, 0]);
  h.ticks(f, 10);
  assert.deepEqual([h.xy(f.player.getLocation()), held(f), fadeUp(f)], [[2906, 10202, 0], false, false]);
});

const fromAfar = (packet) => (f) => f.connection.dispatch([packet(f)]);
const onMachine = (itemId) => fromAfar((f) => ({ type: "item_on_object", objectId: 6080, x: 2885, y: 10188, itemId,
  slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: h.core.Inventory.INTERFACE_ID }));
const ON_ARRIVAL = [
  ["the climb", { at: [2863, 10227, 0], attributes: { librarian: true, clothes: 1 } },
    fromAfar(() => ({ type: "object_option", id: 6092, x: 2859, y: 10228, clickType: 1 })), (f) => count(f, ITEM.BOOK) === 1],
  ["the fuel", { at: [2885, 10194, 0], items: [ITEM.COAL, ITEM.LOGS], attributes: { clothes: 2 } }, onMachine(ITEM.COAL), (f) => attr(f, "machine") === 1],
  ["lighting the machine", { at: [2885, 10194, 0], items: [ITEM.TINDERBOX], attributes: { clothes: 2, machine: 1 } },
    onMachine(ITEM.TINDERBOX), (f) => attr(f, "machine") === 2],
  ["the boat", { at: [2888, 10225, 0] }, fromAfar((f) => ({ type: "npc_option", index: h.spawn(f, 2433, [2893, 10225, 0]).getIndex(),
    clickType: h.core.NpcDefinition.forId(2433).getActions().indexOf("Travel") + 1 })), (f) => h.xy(f.player.getLocation())[1] === 10127],
];
for (const [what, setup, start, done] of ON_ARRIVAL) test(`${what} goes on for a player who opened All Settings on the walk there`, async (t) => {
  const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, setup);
  await start(f);
  h.tick(f);
  await f.connection.dispatch(decodeClientPackets(Buffer.from("5b00740020ffffffff01", "hex"))); // the settings tab's button
  h.tick(f);
  assert.equal(f.player.getInterfaceId(), 134);
  h.ticks(f, 24);
  assert.deepEqual([done(f), held(f), fadeUp(f)], [true, false, false]);
});

for (const [what, setup, start, done] of ON_ARRIVAL) test(`${what} goes on under the box of a prayer above the player's level, clicked on the walk there`, async (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, setup);
  await start(f);
  h.tick(f);
  await h.button(f, 541, 30);
  assert.match(h.shown(f)?.text ?? "", /Prayer/);
  h.ticks(f, 24);
  assert.deepEqual([done(f), held(f), fadeUp(f)], [true, false, false]);
});

/** INVENTORY_MOVE, as the client sends an item dragged to another backpack slot. */
async function drag(f, [from, to]) {
  const items = f.player.getInventory().getItems(), item = items[from];
  await f.connection.dispatch(require("../dist/net/protocol/ClientProtocol").decodeClientPackets(Buffer.from([242, 0, from, 0, to])));
  f.connection.processTurnPackets();
  assert.ok(items[to] === item, "the item moved");
}

const FUEL_DRAGS = {
  "the coal dragged to a free slot": [0, 9], "the logs dragged to a free slot": [1, 9], "the coal dragged onto the logs": [0, 1],
  "the coal dragged onto another item": [0, 2], "another item dragged onto the coal": [2, 0], "another item dragged onto the logs": [2, 1],
  "the coal swapped with an equal one": [0, 3], "the logs swapped with an equal one": [4, 1],
};
for (const [name, slots] of Object.entries(FUEL_DRAGS)) for (const wait of [0, 1]) {
  test(`${name}, ${wait} ticks into the fuelling: both still go in, once`, async (t) => {
    const f = actor(t, { ...SCENES.fuel.setup, items: [ITEM.COAL, ITEM.LOGS, ITEM.TINDERBOX, ITEM.COAL, ITEM.LOGS] });
    const [, , , ...spare] = f.player.getInventory().getItems().slice(0, 5);
    await SCENES.fuel.start(f);
    h.ticks(f, wait);
    assert.equal(attr(f, "machine"), undefined);
    await drag(f, slots);
    h.ticks(f, 5);
    assert.equal(attr(f, "machine"), 1);
    assert.deepEqual([ITEM.COAL, ITEM.LOGS, ITEM.TINDERBOX].map((id) => count(f, id)), [1, 1, 1]);
    assert.ok(spare.every((item) => f.player.getInventory().getItems().includes(item) && item.getId() > 0));
  });
}

test("two equal coals swapped on the walk to the machine still fuel it", async (t) => {
  const f = actor(t, { ...SCENES.fuel.setup, at: [2885, 10194, 0], items: [ITEM.COAL, ITEM.LOGS, ITEM.COAL] });
  await f.connection.dispatch([{ type: "item_on_object", objectId: 6080, x: 2885, y: 10188, itemId: ITEM.COAL, slot: 0, widgetId: h.core.Inventory.INTERFACE_ID }]);
  h.tick(f);
  assert.equal(held(f), false, "still walking");
  await drag(f, [0, 2]);
  h.ticks(f, 12);
  assert.equal(attr(f, "machine"), 1);
  assert.deepEqual([count(f, ITEM.COAL), count(f, ITEM.LOGS)], [1, 0]);
});

const LEVEL_UP = 233;
/** What experience from a cannon, a poisoned target or a lamp comes in on: every scene above, and those the table leaves out. */
const LEVELLED = {
  ...SCENES,
  lighting: {
    setup: { at: BY.vermundi, items: [ITEM.TINDERBOX], attributes: { clothes: 2, machine: 1 } },
    async start(f) {
      await onMachine(ITEM.TINDERBOX)(f);
      for (let i = 0; i < 10 && !held(f); i++) h.tick(f);
      assert.ok(held(f));
    },
    ticks: 5, done: (f) => attr(f, "machine") === 2,
  },
  reading: {
    setup: { at: BY.vermundi, items: [ITEM.BOOK], attributes: { clothes: 1, librarian: true } },
    async start(f) {
      await talkTo(f, NPC.VERMUNDI);
      await go(f, CLOTHES_AGAIN);
    },
    ticks: 4, done: (f) => attr(f, "clothes") === 2,
  },
  "the way back": {
    setup: SCENES.repair.setup,
    async start(f) {
      await SCENES.repair.start(f);
      await h.until(f, "Here you go");
      await go(f, "Return to Keldagrim immediately.");
    },
    ticks: 6, done: (f) => h.xy(f.player.getLocation()).join() === "2906,10202,0",
  },
  statue: {
    setup: { at: BY.blasidar, attributes: { model: 7 } },
    async start(f) {
      await talkTo(f, NPC.BLASIDAR);
      await go(f);
    },
    ticks: 22, done: (f) => stage(f) === 30 && h.callsNamed(f, "sendCameraReset").length === 1,
  },
  "the boat": {
    setup: { at: [2892, 10225, 0] },
    async start(f) {
      await ON_ARRIVAL.find(([what]) => what === "the boat")[2](f);
      for (let i = 0; i < 10 && !held(f); i++) h.tick(f);
      assert.ok(held(f));
    },
    ticks: 7, done: (f) => h.xy(f.player.getLocation())[1] === 10127,
  },
};
for (const [name, scene] of Object.entries(LEVELLED)) test(`${name}: a level gained at any tick does not end it, and is announced once after it`, async (t) => {
  t.mock.method(Math, "random", () => 0);
  const ups = (f) => h.callsNamed(f, "sendChatboxInterface").filter(({ args }) => args[0] === LEVEL_UP).length;
  for (let at = 0; at < scene.ticks; at++) {
    const f = actor(t, scene.setup);
    await scene.start(f);
    h.ticks(f, at);
    const inside = held(f);
    f.player.getSkillManager().addExperience(h.core.Skill.FARMING, 50000);
    if (inside) assert.equal(ups(f), 0, `+${at}: it waits`);
    h.ticks(f, scene.ticks + 3);
    // The talk after it, and the scroll of the finished quest, come first.
    if (f.player.getInterfaceId() > 0) await f.connection.dispatch([{ type: "interface_close" }]);
    for (let i = 0; i < 20 && ups(f) === 0; i++) {
      const line = h.shown(f);
      if (line?.who === "menu") await h.choose(f, line.text.split("|").at(-1).trim());
      else if (line) await h.continueLine(f);
      else h.tick(f);
    }
    assert.deepEqual([scene.done(f), held(f), fadeUp(f), ups(f)], [true, false, false, 1], `+${at}`);
  }
});
