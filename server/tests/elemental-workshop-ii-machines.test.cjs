// Run after `yarn build`: node --test tests/elemental-workshop-ii-machines.test.cjs
// Elemental Workshop II's machines with real packets, tick by tick against the public rsprox.com recording
// a1475de85bcb4b23befb314fd5aed33f. elemental-workshop-ii-exits.test.cjs has what cuts them short.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const e = require("./elemental-workshop-ii-harness.cjs");

const { MACHINES, LEVERS, READY, pull, started, EXITS } = e;
const { RAISE, CART, PRESS, DOOR_LEVER, CORKSCREW, INLET, FAN } = e.LOCS;
let I, core;
before(async () => { await e.start(); core = e.core; I = core.ItemIdentifiers; });
after(e.stop);

/** A message box is sent to the chatbox's log too. */
const shown = (f, tick) => e.on(f, tick).filter((line, _, all) => !line.startsWith("open") && !(line.startsWith("chat") && all.includes(line.replace("chat", "box"))));

for (const [name, loc, at, bits, table, held = Math.max(...Object.keys(table))] of MACHINES) {
  test(`${name}: each tick as recorded, the player busy until it is done`, async (t) => {
    const f = await e.below(t, { bits });
    e.stand(f, ...at);
    f.log.length = 0;
    await e.click(f, ...loc);
    const start = e.until(f, started(table), 4);
    e.tick(f, 7);
    const box = Object.values(table).flat().some((line) => line.startsWith("box"));
    for (let n = 0; n <= 6; n++) {
      const want = [...(table[n] ?? [])];
      if (n === 1) want.push("busy=1"); // standing: told a tick later (t1090-1091, t1114-1115, t1278-1279)
      if (n === held && !box) want.push("busy=0");
      assert.deepEqual(shown(f, start + n), want.sort(), `+${n}`);
    }
    assert.equal(e.held(f), false);
    if (!box) return;
    // Busy until the last box is answered (t1132-1137, t1185-1190, t1208-1212, t1279-1283), through the fan's two (t1272-1277).
    f.log.length = 0;
    for (let n = 0; n < 3 && e.mounted(f) !== undefined; n++) {
      assert.equal(e.bit(f, "busy"), 1);
      e.tick(f);
      await e.next(f);
    }
    assert.deepEqual(f.log.filter(([, line]) => line.startsWith("busy")).map(([, line]) => line), ["busy=0"]);
    assert.equal(e.mounted(f), undefined);
  });
}

test("the cart lever: the cart off a tick after the pull, with twelve rounds of its rumble, and the player free (t1123-1124)", async (t) => {
  const f = await e.below(t, { bits: READY });
  e.stand(f, 1956, 5152);
  f.log.length = 0;
  await e.click(f, ...CART);
  const start = e.until(f, "anim 4909", 10);
  assert.equal(start - e.lastStep(f), 2);
  assert.deepEqual(shown(f, start), [...pull(1953, 5151), "busy=1"].sort());
  e.tick(f);
  assert.deepEqual(shown(f, start + 1), ["busy=0", "jig_pos=1", "sound 3167 loops 12"]);
});

test("every lever waits two ticks after the last step, busy from the pull; the corkscrew and the valves go at once", async (t) => {
  for (const [name, loc, at, bits, table, held = Math.max(...Object.keys(table))] of MACHINES) {
    const f = await e.below(t, { bits });
    e.stand(f, ...(loc[2] > 5160 ? [1951, 5158] : [1956, 5152]));
    f.log.length = 0;
    await e.click(f, ...loc);
    const start = e.until(f, started(table), 10);
    assert.equal(start - e.lastStep(f), LEVERS.has(loc) ? 2 : 1, name);
    assert.equal(e.on(f, start).includes("busy=1"), LEVERS.has(loc) && held > 0, `${name}: busy with the pull`);
    e.tick(f, 7);
    assert.equal(e.held(f), false, name);
  }
});

test("a walk or a second pull while a machine holds them is dropped, on the tick it lets go too; the next click counts (t1072-1074)", async (t) => {
  const f = await e.below(t, { bits: { ...READY, fire_pos: 1, jig_state: 1 } });
  e.stand(f, 1953, 5149);
  await e.click(f, ...RAISE);
  const start = e.until(f, "anim 4909");
  for (let n = 1; n <= 5; n++) {
    await e.walk(f, 1954, 5148);
    await e.click(f, ...RAISE);
    e.tick(f);
    assert.equal(e.where(f), "1953,5149,2", `+${n}`);
  }
  assert.ok(e.on(f, start + 5).includes("busy=0"));
  await e.walk(f, 1954, 5148);
  e.tick(f);
  assert.equal(e.where(f), "1954,5148,2");
  e.tick(f, 6);
  assert.equal(f.log.filter(([, line]) => line === "anim 4909").length, 1, "one pull");
});

test("two clicks on one tick pull once", async (t) => {
  for (const loc of [RAISE, CORKSCREW, INLET, CART]) {
    const f = await e.below(t, { bits: { ...READY, water_door: loc === CORKSCREW ? 1 : 0 } });
    e.stand(f, loc[1], loc[2] > 5155 ? 5160 : loc === CART ? 5150 : 5149);
    f.log.length = 0;
    await e.click(f, ...loc);
    await e.click(f, ...loc);
    e.tick(f, 9);
    assert.equal(f.log.filter(([, line]) => /^(anim|valve_1=)/.test(line)).length, 1, `${loc[0]}`);
  }
});

test("the gantry stairs hold the player for the climb (t760-762)", async (t) => {
  const f = await e.below(t);
  e.stand(f, 1952, 5149);
  f.log.length = 0;
  await e.click(f, 18610, 1949, 5149);
  const start = e.until(f, "anim 828");
  assert.equal(start - e.lastStep(f), 2);
  assert.ok(e.on(f, start).includes("busy=1"));
  await e.walk(f, 1952, 5149);
  e.tick(f, 2);
  assert.ok(e.on(f, start + 2).includes("busy=0"));
  assert.equal(e.where(f), "1948,5149,3");
});

test("during a pull the run orb, the pack, an emote, a spell, a tab and Escape do nothing; after it they work", async (t) => {
  const items = [[I.LEVER_SCHEMATIC], [I.SCROLL_3], [I.CRANE_SCHEMATIC], [I.BRONZE_DAGGER], [I.VARROCK_TELEPORT], [I.LAW_RUNE], [I.AIR_RUNE, 3], [I.FIRE_RUNE]];
  const spell = core.CacheDefinitions.getSpellByName("Varrock Teleport").widgetId;
  const button = (widgetId, slot = -1) => ({ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum: 1, slot, itemId: -1 });
  const running = (f) => f.p.isRunningReturn();
  /** What each does, sent as the client sends it, and how it shows. */
  const CLICKS = {
    "the run orb": [(f) => f.connection.dispatch([{ type: "varp_transmit", varpId: 173, value: running(f) ? 0 : 1 }], true), (f, was) => running(f) !== was.running],
    "Read, the lever schematic": [(f) => e.pack(f, I.LEVER_SCHEMATIC, "Read"), (f) => f.p.getInterfaceId() === 466],
    "Read, the note": [(f) => e.pack(f, I.SCROLL_3, "Read"), (f) => f.p.getInterfaceId() === 222],
    "Read, the crane schematic": [(f) => e.pack(f, I.CRANE_SCHEMATIC, "Read"), (f) => e.mounted(f) === 229],
    "Drop": [(f) => e.pack(f, I.BRONZE_DAGGER, "Drop"), (f) => f.p.getInventory().getAmount(I.BRONZE_DAGGER) === 0],
    "Break": [(f) => e.pack(f, I.VARROCK_TELEPORT, "Break"), (f) => f.p.getInventory().getAmount(I.VARROCK_TELEPORT) === 0],
    "an emote": [(f) => f.connection.dispatch([button((216 << 16) | 2, 0)], true), (f, was) => f.log.slice(was.lines).some(([, line]) => line.startsWith("anim"))],
    "a teleport spell": [(f) => f.connection.dispatch([button(spell)], true), (f) => f.p.isTeleportingReturn() || !f.p.getPrivateArea()],
  };
  for (const [name, [send, did]] of Object.entries(CLICKS)) {
    for (const held of [true, false]) {
      const f = await e.below(t, { items, bits: { ...READY, fire_pos: 1, jig_state: 1 } });
      e.stand(f, 1953, 5149);
      if (held) {
        await e.click(f, ...RAISE);
        e.until(f, "busy=1");
        await f.connection.dispatch([{ type: "interface_close" }], true);
      }
      const was = { running: running(f), lines: f.log.length }, slots = JSON.stringify(f.p.getInventory().getItems().map((item) => [item?.getId(), item?.getAmount()]));
      await send(f);
      e.tick(f, held ? 1 : 3);
      assert.equal(did(f, was), !held, `${name}, ${held ? "held" : "free"}`);
      if (!held) continue;
      assert.deepEqual([f.p.getInterfaceId(), e.mounted(f), e.held(f), e.bit(f, "busy")], [-1, undefined, true, 1], name);
      assert.equal(JSON.stringify(f.p.getInventory().getItems().map((item) => [item?.getId(), item?.getAmount()])), slots, name);
      e.tick(f, 4);
      assert.deepEqual([e.held(f), e.bit(f, "fire_state")], [false, 2], name);
      assert.equal(did(f, was), false, `${name}, and nothing of it is left for later`);
    }
  }
});

test("a click whose arrive delay comes to nothing holds up no walk: moved away, or a lever that won't go", async (t) => {
  const walks = async (f, id) => {
    const at = f.p.getLocation();
    await f.connection.dispatch([{ type: "move", worldX: at.getX() + 1, worldY: at.getY(), modifierFlags: 0 }]);
    e.tick(f, 2);
    assert.equal(f.p.getLocation().getX(), at.getX() + 1, id);
  };
  for (const [name, loc, from] of [["the crane", RAISE, [1954, 5149]], ["the cart", CART, [1954, 5150]], ["the press", PRESS, [1951, 5154]]]) {
    const f = await e.below(t, { bits: READY });
    e.stand(f, ...from);
    await e.click(f, ...loc);
    for (let i = 0; i < 4 && !f.p.getMovementQueue().didMovePreviousCycle(); i++) e.tick(f);
    f.p.moveTo(new core.Location(3213, 3424, 0));
    f.p.setNeedsPlacement(false);
    await walks(f, `${name}: moved`);
    assert.ok(!f.log.some(([, line]) => line === "anim 4909"), name);
  }
  // The tank's door with its rack out, and the cart's lever with the cart on its way.
  const door = await e.below(t, { bits: { ...READY, water_door: 2 } });
  e.stand(door, 1954, 5160);
  await e.click(door, ...DOOR_LEVER);
  e.tick(door);
  const [x] = e.where(door).split(",");
  await e.walk(door, Number(x), 5159);
  e.tick(door);
  assert.equal(e.where(door), `${x},5159,2`, "the door");
  const cart = await e.below(t, { bits: READY });
  e.stand(cart, 1953, 5150);
  await e.click(cart, ...CART);
  e.until(cart, "jig_pos=1");
  await e.walk(cart, 1954, 5149);
  e.tick(cart, 2);
  await e.click(cart, ...CART);
  for (let i = 0; i < 4 && !cart.p.getMovementQueue().didMovePreviousCycle(); i++) e.tick(cart);
  const at = e.where(cart).split(",").map(Number);
  await e.walk(cart, at[0], at[1] - 1);
  e.tick(cart);
  assert.equal(e.where(cart), `${at[0]},${at[1] - 1},2`, "the cart");
});

test("busy while the quest's own windows are open: the note and the lever schematic at once, the junction box a tick later (t278-281, t836-840, t768-784)", async (t) => {
  for (const [item, group] of [[I.SCROLL_3, 222], [I.LEVER_SCHEMATIC, 466]]) {
    const f = await e.below(t, { items: [[item]] });
    f.log.length = 0;
    await e.pack(f, item, "Read");
    assert.deepEqual([f.p.getInterfaceId(), e.bit(f, "busy")], [group, 1]);
    e.tick(f, 2);
    await e.closeWindow(f);
    assert.deepEqual(f.log.filter(([, line]) => line.startsWith("busy")).map(([, line]) => line), ["busy=1", "busy=0"]);
  }
  const f = await junction(t);
  const open = f.log.findLast(([, line]) => line === "open 262")[0];
  e.tick(f);
  assert.deepEqual(f.log.filter(([tick, line]) => tick >= open && line.startsWith("busy")), [[open + 1, "busy=1"]]);
  await e.closeWindow(f);
  assert.equal(e.bit(f, "busy"), 0);
});

test("two players' machines run side by side, and one leaving stops neither the other's crane nor their cart", async (t) => {
  const one = await e.below(t, { bits: READY });
  const two = await e.below(t, { bits: { ...READY, fire_pos: 1, jig_state: 1 } });
  e.stand(one, 1953, 5150);
  two.clock = 0;
  e.stand(two, 1953, 5149);
  await e.click(one, ...CART);
  await e.click(two, ...RAISE);
  e.tick(one, 2);
  assert.equal(e.held(one), false);
  assert.equal(e.held(two), true);
  e.logout(one);
  e.tick(two, 5);
  assert.equal(e.bit(two, "fire_state"), 2);
  assert.equal(e.held(two), false);
  assert.equal(e.bit(two, "jig_pos"), 0, "the first player's cart is their own");
});

test("a cog goes on from the tile west of its pin: at once there, a tick later with the step for a player beside it", async (t) => {
  const PINS = [["cog_1", I.SMALL_COG, 18722, 5157, 1], ["cog_2", I.MEDIUM_COG, 3429, 5157, 2], ["cog_3", I.LARGE_COG, 18721, 5156, 3]];
  for (const [cog, item, pin, y, value] of PINS) {
    // Standing there (a1475de8 t1047), beside it (a1475de8 t857-858, t1027-1028, f0b763e5 t1107-1108, t1262-1263) and from across the floor.
    for (const [from, wait] of [[[1958, y], 1], [[1959, y === 5157 ? 5158 : 5155], 2], [[1951, 5158], null]]) {
      const f = await e.below(t, { items: [[item]] });
      e.stand(f, ...from);
      const clicked = f.clock;
      await e.use(f, item, pin, 1959, y);
      const put = e.until(f, `${cog}=${value}`, 10);
      if (wait) assert.equal(put - clicked, wait, `${cog} from ${from}`);
      assert.equal(e.where(f), `1958,${y},2`, `${cog} from ${from}`);
      assert.equal(f.p.getInventory().getAmount(item), 0);
      assert.ok(e.on(f, put).includes("sound 3178"));
    }
  }
});

test("a player carried off between the click and the cog keeps the cog; of two in the pack the clicked one goes", async (t) => {
  for (const exit of ["death", "teleport", "being moved", "a forced move"]) {
    const f = await e.below(t, { items: [[I.SMALL_COG]] });
    e.stand(f, 1959, 5158);
    await e.use(f, I.SMALL_COG, 18722, 1959, 5157);
    e.tick(f);
    await EXITS[exit](f);
    e.tick(f, 3);
    assert.equal(e.bit(f, "cog_1"), 0, exit);
  }
  // With the clicked one gone by then, neither.
  for (const gone of [false, true]) {
    const f = await e.below(t, { items: [[I.SMALL_COG], [I.SMALL_COG]] });
    e.stand(f, 1959, 5158);
    await e.useSlot(f, 1, 18722, 1959, 5157);
    e.tick(f);
    if (gone) f.p.getInventory().deleteAtSlot(1, 1);
    e.tick(f);
    assert.deepEqual([0, 1].map((slot) => f.p.getInventory().getItems()[slot]?.getId() === I.SMALL_COG), [true, false]);
    assert.equal(e.bit(f, "cog_1"), gone ? 0 : 1);
  }
});

test("the press and the fan work on a cart still on its way (a1475de8 t1123-1134, f0b763e5 t1506-1517)", async (t) => {
  const spot = (f) => { const at = e.cart(f).getLocation(); return f.p.getPrivateArea().toSource(at); };
  const press = await e.below(t, { bits: { ...READY, jig_state: 2 } });
  e.stand(press, 1953, 5150);
  await e.click(press, ...CART);
  const sent = e.until(press, "jig_pos=1");
  await e.walk(press, 1951, 5153);
  e.tick(press, 7);
  await e.click(press, ...PRESS);
  assert.equal(e.until(press, "jig_state=3") - sent, 10);
  assert.deepEqual([spot(press).getX(), spot(press).getY()], [1946, 5151], "four tiles short of the press");
  e.tick(press, 6);
  assert.deepEqual([spot(press).getX(), spot(press).getY()], [1946, 5155], "and on to it");

  const fan = await e.below(t, { bits: { ...READY, jig_pos: 2, jig_state: 4 } });
  e.stand(fan, 1953, 5150);
  await e.click(fan, ...CART);
  const left = e.until(fan, "jig_pos=3");
  await e.walk(fan, 1958, 5154);
  e.tick(fan, 8);
  await e.click(fan, ...FAN);
  assert.equal(e.until(fan, "jig_state=5") - left, 10);
  assert.deepEqual([spot(fan).getX(), spot(fan).getY()], [1961, 5158], "three tiles short of the tunnel");
});

/** The junction box open with two of its pipes in; `third` puts in the last. */
const junction = async (t) => {
  const f = await e.below(t, { bits: { pipe_1: 5, pipe_2: 6 } });
  e.stand(f, 1943, 5152, 3);
  await e.click(f, 18641, 1943, 5153);
  e.until(f, "open 262", 3);
  assert.equal(f.p.getInterfaceId(), 262);
  const press = (childId) => ({ type: "widget_action", widgetId: (262 << 16) | childId, groupId: 262, childId, buttonNum: 1, slot: -1, itemId: -1 });
  f.third = async () => {
    f.log.length = 0;
    await f.connection.dispatch([press(38), press(39)], true);
    return f.clock;
  };
  return f;
};

test("the junction box closes and the player speaks a tick after the third pipe (t783-784, f0b763e5 t983-984)", async (t) => {
  for (const closed of [false, true]) { // the client may close the box by itself
    const f = await junction(t), put = await f.third();
    assert.deepEqual(shown(f, put), ["pipe_3=13", "sound 3179"]);
    assert.equal(f.p.getInterfaceId(), 262);
    if (closed) await f.connection.dispatch([{ type: "interface_close" }], true);
    e.tick(f);
    assert.deepEqual(shown(f, put + 1).filter((line) => !/^(chat|busy)/.test(line)), ["box I hope I got that right.", "head 588"]);
    assert.equal(e.bit(f, "busy"), 1);
    assert.notEqual(f.p.getInterfaceId(), 262);
  }
});

test("a player who has left the box, or has anything else open, a tick after the third pipe says nothing, and what is open stays", async (t) => {
  const said = (f) => f.log.some(([, line]) => line === "box I hope I got that right.");
  const close = (f) => f.connection.dispatch([{ type: "interface_close" }], true);
  const LEAVE = {
    ...Object.fromEntries(["death", "teleport", "being moved", "a forced move"].map((exit) => [exit, EXITS[exit]])),
    "a walk": async (f) => { const at = e.tile(f, 1944, 5152, 3); await f.connection.dispatch([{ type: "interface_close" }, { type: "move", worldX: at.getX(), worldY: at.getY(), modifierFlags: 0 }], true); },
    "a move to Varrock": (f) => { f.p.moveTo(new core.Location(3213, 3424, 0)); },
  };
  for (const [exit, leave] of Object.entries(LEAVE)) {
    const f = await junction(t);
    await f.third();
    await leave(f);
    e.tick(f, 2);
    assert.equal(said(f), false, exit);
  }
  for (const [window, [show, isUp]] of Object.entries(e.WINDOWS)) {
    for (const closed of [true, false]) {
      const f = await junction(t);
      await f.third();
      if (closed) await close(f);
      show(f);
      e.tick(f, 2);
      assert.deepEqual([said(f), isUp(f)], [false, true], `${window}, the box ${closed ? "closed" : "open"}`);
    }
  }
  const f = await junction(t);
  await f.third();
  await close(f);
  e.FOREIGN[229](f);
  e.tick(f, 2);
  assert.deepEqual([said(f), e.mounted(f)], [false, 229], "another's box");
});

test("the junction box's inlets do nothing once it is closed, or for a player who is no longer at it", async (t) => {
  const AWAY = {
    closed: (f) => f.connection.dispatch([{ type: "interface_close" }], true),
    "closed and in Varrock": async (f) => { await AWAY.closed(f); f.p.moveTo(new core.Location(3213, 3424, 0)); },
    "still open in Varrock": (f) => { f.p.moveTo(new core.Location(3213, 3424, 0)); },
    "a forced move": EXITS["a forced move"], teleport: EXITS.teleport, death: EXITS.death,
  };
  for (const [name, leave] of Object.entries(AWAY)) {
    const f = await junction(t);
    await leave(f);
    await f.third();
    e.tick(f, 2);
    assert.deepEqual(f.log.filter(([, line]) => /^(pipe|box)/.test(line)), [], name);
  }
});

test("the line of a climb onto the machine floor comes after the landing: up from the extractor room as down the hatch", async (t) => {
  const f = await e.below(t);
  const [[landed]] = f.log.filter(([, line]) => line === "at 1955,5155,2");
  assert.equal(f.log.find(([, line]) => line === "chat You climb down the stairs.")[0], landed + 1);
  e.stand(f, 1947, 5159, 0);
  f.log.length = 0;
  await e.click(f, 18599, 1948, 5159);
  const up = e.until(f, "at 1950,5158,2");
  assert.deepEqual(shown(f, up), []);
  e.tick(f);
  assert.deepEqual(shown(f, up + 1), ["chat You climb up the stairs."]);
});

const { HAT, magic, seated } = e;

test("the extractor: each tick of its scene, the player busy from the second to the last (t1349-1360)", async (t) => {
  const f = await seated(t);
  await e.click(f, ...HAT);
  const start = e.until(f, "busy=1") - 1;
  e.tick(f, 12);
  const table = {
    1: ["anim 4884", "busy=1", "sound 3176"], 2: ["loc_del 1962,5150,0"], 3: ["loc_anim 1962,5148,0 shape 10: 4897", "sound 3173"],
    7: ["main=10", "mind_jig=2"], 8: ["loc 1962,5150,0: 18690"], 11: ["busy=0", "chat You feel magically weakened."],
  };
  for (let n = 0; n <= 12; n++) assert.deepEqual(shown(f, start + n), table[n] ?? [], `+${n}`);
  assert.equal(e.where(f), "1961,5150,0");
  assert.equal(magic(f), 50);
  assert.equal(e.held(f), false);
});

for (const climb of ["hatch", "basement"]) {
  test(`the delayed line from the ${climb} stops if moved or teleporting on landing`, async (t) => {
    for (const exit of ["same tile", "forced move", "teleport"]) {
      const f = climb === "hatch" ? e.visitor(t) : await e.below(t);
      if (climb === "hatch") {
        await e.click(f, 3413, 2719, 9890);
        e.until(f, "at 1955,5155,2");
      } else {
        e.stand(f, 1947, 5159, 0);
        f.log.length = 0;
        await e.click(f, 18599, 1948, 5159);
        e.until(f, "at 1950,5158,2");
      }
      const at = f.p.getLocation().clone();
      if (exit === "same tile") f.p.moveTo(at);
      else if (exit === "teleport") await EXITS.teleport(f);
      else {
        const move = new core.ForceMovement(at, new core.Location(0, 1), 0, 90, 0, -1);
        core.TaskManager.submit(new core.ForceMovementTask(f.p, 3, move));
      }
      e.tick(f, 2);
      assert.deepEqual(f.log.filter(([, line]) => line.startsWith("chat You climb")), [], exit);
    }
  });
}

test("no busy pulse on death as the junction box opens", async (t) => {
  const f = await junction(t);
  await EXITS.death(f);
  e.tick(f, 2);
  assert.deepEqual(f.log.filter(([, line]) => line.startsWith("busy")), []);
});
