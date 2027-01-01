// Run after yarn build. Real map, plugins, object clicks, skillmulti packets and replies.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
require("./helpers/clean-hook-log.cjs");

const IRON = 2351, STEEL = 2353;
const dispenser = { type: "object_option", id: 9092, x: 1940, y: 4963, clickType: 1 };
before(() => h.setup([[1940, 4963], [3222, 3218]], { definitions: true }));
after(h.teardown);

function smith(t, iron, steel, at = [1939, 4963, 0], conveyor = []) {
  const bars = { [IRON]: iron, [STEEL]: steel };
  const f = h.actor(t, { at, attributes: { "blast-furnace": { coffer: 20000, bars, conveyor } } });
  h.ticks(f, 2);
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  f.menus = [];
  session.sendClientPacket = (packet, ...rest) => {
    // WIDGET_RUN_SCRIPT: opcode, two-byte length, script id and typed arguments.
    if (packet[0] === 110 && packet.readInt32BE(3) === 2046) {
      const args = [];
      for (let i = 0, offset = 8; i < packet[7]; i++) {
        if (packet[offset++] === 1) {
          args.push(packet.readInt32BE(offset));
          offset += 4;
        } else {
          const end = packet.indexOf(0, offset);
          args.push(packet.toString("latin1", offset, end));
          offset = end + 1;
        }
      }
      args[1] = args[1].replace(/\|+$/, "");
      f.menus.push(args);
    }
    return send(packet, ...rest);
  };
  return f;
}

async function open(f) {
  await h.dispatch(f, dispenser);
  for (let i = 0; i < 12 && !f.menus.length; i++) h.tick(f);
  assert.equal(f.menus.length, 1);
}

const choose = (f, slot, amount) => h.dispatch(f, {
  type: "dialogue_continue", widgetId: (270 << 16) | (15 + slot), childIndex: amount,
});
const counts = (f) => [IRON, STEEL].map((id) => f.player.getInventory().getAmount(id));

// Rev 241 aaf0f478 t168-170 and rev 242 e5f91789 t170-172, t1291-1293.
test("iron precedes steel even when the first quantity is larger than the iron stack", async (t) => {
  const f = smith(t, 1, 27);
  await open(f);
  assert.deepEqual(f.menus[0], [17, "What would you like to take?|Iron bar|Steel bar", 27,
    IRON, STEEL, ...Array(16).fill(-1), 27]);
  await choose(f, 0, 27);
  assert.deepEqual(counts(f), [1, 0]);
  assert.equal(f.player.getPacketSender().getVarbit(943), 27);
  assert.equal(h.shown(f)?.text, "You take one iron bar from the dispenser.");
  await h.continueLine(f);
  f.menus.length = 0;
  await open(f);
  assert.deepEqual(f.menus[0].slice(0, 4), [17, "How many would you like to take?|Steel bar", 27, STEEL]);
  await choose(f, 0, 27);
  assert.deepEqual(counts(f), [1, 27]);
});

test("the second button takes steel and leaves the other smith's bars alone", async (t) => {
  const f = smith(t, 23, 5, [1937, 4963, 0]), other = smith(t, 1, 27);
  await open(f);
  await open(other);
  await choose(f, 1, 23);
  assert.deepEqual(counts(f), [0, 5]);
  assert.equal(f.player.getPacketSender().getVarbit(942), 23);
  assert.deepEqual(counts(other), [0, 0]);
  await choose(other, 0, 27);
  assert.deepEqual(counts(other), [1, 0]);
});

const { AWAY, CLICKS, OTHER_BOXES, send, widget, readyToTeleport, logout } = require("./helpers/tears-of-guthix-interrupts.cjs");
const select = { type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 1 };
const sender = (f) => f.player.getPacketSender();

for (const stock of [1, 2]) {
  test("landing packet collects only old stock, iron bars = " + stock, async t => {
    const load = { item: 440, count: 3, tiles: 0 };
    const f = smith(t, stock, 0, undefined, [load]);
    if (stock === 2) await open(f);
    for (let i = 0; i < 5 && load.tiles < 4; i++) h.tick(f);
    assert.equal(load.tiles, 4);
    const xp = () => f.player.getSkillManager().getSkills().getExperiences()[h.core.Skill.SMITHING.getIndex()];
    const before = xp();
    const contents = () => [sender(f).getVarbit(951), sender(f).getVarbit(942), xp() - before];
    await f.connection.dispatch([stock === 1 ? dispenser : { ...select, childIndex: 2 }]);
    h.tick(f);
    assert.deepEqual(counts(f), [stock, 0]);
    assert.deepEqual(contents(), [3, 0, 0]);
    h.tick(f);
    assert.deepEqual(contents(), [0, 3, 37.5]);
  });
}

const force = (f) => f.player.setForceMovement(new h.core.ForceMovement(
  f.player.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 30, 0, -1));

const exits = {
  ...AWAY, ...CLICKS,
  logout: (f) => { logout(f); f.player.setRegistered(false); },
  "forced move": force,
  "force cleared": f => { force(f); f.player.setForceMovement(null); f.player.getUpdateFlag().reset(); },
  "hold released": f => f.player.getMovementQueue().setBlockMovement(true).setBlockMovement(false),
  "finished force": (f) => { force(f); f.player.setForceMovement(null); },
  "raw move": (f) => send(f, { type: "move", worldX: 1945, worldY: 4959, modifierFlags: 0 }),
  bank: (f) => f.player.getBank(0).open(),
  submodal: (f) => sender(f).sendSubInterface((161 << 16) | 16, 392, 0),
  replacement: OTHER_BOXES["a statement"],
};

test("a direct remount of group 270 survives a stale Take reply", async (t) => {
  const f = smith(t, 1, 27);
  await open(f);
  const target = (162 << 16) | 568;
  const original = sender(f).getSubInterfaceAt(target);
  sender(f).sendSubInterface(target, 270, 0);
  const replacement = sender(f).getSubInterfaceAt(target);
  assert.equal(replacement?.groupId, 270);
  assert.notEqual(replacement, original);
  await send(f, select);
  assert.equal(sender(f).getSubInterfaceAt(target), replacement);
  assert.equal(f.player.getCreationMenu(), null);
  assert.deepEqual(counts(f), [0, 0]);
});

test("held and instant prompts keep their replies and allow a fresh Take", async (t) => {
  for (const iron of [0, 1]) for (const held of [true, false]) for (const amount of [true, false]) {
    const f = smith(t, iron, 27);
    await open(f);
    let answered = false;
    const action = { execute: () => { answered = true; } };
    const reply = amount ? { type: "dialogue_amount", amount: 5 } : { type: "dialogue_input", value: "test" };
    if (amount) {
      f.player.setEnteredAmountAction(action);
      sender(f).sendEnterAmountPrompt("How many?");
    } else {
      f.player.setEnteredSyntaxAction(action);
      sender(f).sendEnterInputPrompt("Who?");
    }
    if (held) h.tick(f);
    else await send(f, reply);
    await send(f, select);
    assert.deepEqual(counts(f), [0, 0]);
    assert.equal(f.player.getCreationMenu(), null);
    if (held) {
      assert.equal(sender(f).hasInputPrompt(), true);
      assert.equal(answered, false);
      await send(f, reply);
    }
    assert.equal(answered, true);
    f.menus.length = 0;
    await open(f);
    await send(f, select);
    assert.deepEqual(counts(f), iron ? [1, 0] : [0, 1]);
  }
});

test("a stale dispenser button cannot collect after an interruption or close its replacement", async (t) => {
  const failures = [];
  for (const iron of [0, 1]) for (const [name, leave] of Object.entries(exits)) {
    const f = smith(t, iron, 27);
    if (name.includes("teleport")) readyToTeleport(f);
    await open(f);
    await leave(f);
    await send(f, select);
    if (counts(f).some(Boolean) || f.player.getCreationMenu()) failures.push([iron, name]);
    if (name === "replacement" && h.shown(f)?.text !== "An unrelated line.") failures.push("lost replacement");
    if (name === "bank" && f.player.getInterfaceId() !== 12) failures.push("lost bank");
    if (name === "submodal" && sender(f).getSubInterfaceAt((161 << 16) | 16)?.groupId !== 392) failures.push("lost modal");
  }
  assert.deepEqual(failures, []);
});

test("Inventory keeps Take usable, a new creation menu receives its own reply, and shutdown can be called off", async (t) => {
  const f = smith(t, 1, 27);
  await open(f);
  let made;
  sender(f).sendCreationMenu(new h.core.CreationMenu("Other", [952], { execute: (id) => { made = id; } }));
  await send(f, select);
  assert.equal(made, 952);
  assert.deepEqual(counts(f), [0, 0]);
  f.menus.length = 0;
  await open(f);
  h.PM.emitServerShutdown({});
  await send(f, select);
  assert.deepEqual(counts(f), [0, 0]);
  f.menus.length = 0;
  await open(f);
  const menu = f.player.getCreationMenu();
  assert.ok(menu);
  f.player.getInventory().adds(952, 1);
  assert.equal(f.player.getInventory().getAmount(952), 1);
  await send(f, widget(161, 62));
  h.tick(f);
  assert.equal(f.player.getCreationMenu(), menu);
  await send(f, select);
  assert.deepEqual(counts(f), [1, 0]);
});

const belt = { type: "object_option", id: 9100, x: 1943, y: 4967, clickType: 1 };

test("the belt cues placement and landing once, and stays silent on refusal", async t => {
  const f = smith(t, 0, 0, [1942, 4967, 0]);
  const { Skill } = h.core;
  f.player.getSkillManager().setMaxLevels(Skill.SMITHING, 60, false).setCurrentLevel(Skill.SMITHING, 60, false);
  const cues = () => f.calls.filter(c => c.name === "sendSoundEffect" && [2739, 1054].includes(c.args[0]))
    .map(c => c.args[0]);
  const scripts = [];
  const script = sender(f).sendClientScript.bind(sender(f));
  sender(f).sendClientScript = (...args) => {
    if (args[0] === 6665) scripts.push(args);
    return script(...args);
  };
  await h.dispatch(f, belt);
  assert.deepEqual(cues(), []);
  assert.deepEqual(scripts, []);
  await h.continueLine(f);
  f.player.getInventory().adds(440, 2);
  f.player.getInventory().adds(453, 1);
  await h.dispatch(f, belt);
  assert.equal(h.shown(f)?.title, "Add all your ore to the furnace?");
  assert.equal(h.shown(f)?.text, "Yes|Yes, and don't ask again.|No");
  assert.equal(sender(f).getVarbit(12393), 1);
  assert.equal(f.player.getInventory().getAmount(440), 2);
  assert.deepEqual(cues(), []);
  assert.deepEqual(scripts, [[6665, 1]]);
  await send(f, { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 2 });
  assert.equal(sender(f).getVarbit(12393), 0);
  assert.equal(f.player.getInventory().getAmount(440), 0);
  assert.deepEqual(cues(), [2739]);
  assert.deepEqual(scripts, [[6665, 1]]);
  h.ticks(f, 3);
  assert.deepEqual(cues(), [2739]);
  h.tick(f);
  assert.deepEqual(cues(), [2739, 1054]);
  assert.equal(sender(f).getVarbit(951), 2);
  assert.equal(sender(f).getVarbit(943), 0);
  assert.equal(sender(f).getVarbit(942), 0);
  h.tick(f);
  assert.equal(sender(f).getVarbit(951), 0);
  assert.equal(sender(f).getVarbit(943), 1);
  assert.equal(sender(f).getVarbit(942), 1);
});

async function early(t, count = 2, unwatched = false) {
  const f = smith(t, 0, 0, undefined, [{ item: 440, count, tiles: 0 }]);
  f.player.getEquipment().setItem(h.core.Equipment.HANDS_SLOT, new h.core.Item(h.core.ItemIdentifiers.ICE_GLOVES, 1));
  f.player.getInventory().adds(952, 1);
  if (unwatched) {
    f.player.setPlayerBot(true);
    assert.ok(f.player.isUnwatchedBot());
  }
  await h.dispatch(f, dispenser);
  assert.equal(f.menus.length, 0);
  assert.equal(h.shown(f), null);
  return f;
}

const waitExits = {
  ...exits,
  logout: f => f.player.onLogout(),
  shutdown: () => h.PM.emitServerShutdown({}),
  creation: f => sender(f).sendCreationMenu(new h.core.CreationMenu("Other", [952], { execute() {} })),
};
const { each } = require("./helpers/tears-of-guthix-interrupts.cjs");

test("an interrupted early Take never opens over a later action", async () => {
  for (const [name, leave] of Object.entries(waitExits)) await each(async t => {
    const f = await early(t);
    if (name.includes("teleport")) readyToTeleport(f);
    await leave(f);
    const menus = f.menus.length;
    const replacement = f.player.getCreationMenu();
    h.ticks(f, 8);
    assert.equal(f.menus.length, menus, name);
    assert.deepEqual(counts(f), [0, 0]);
    if (name === "creation") {
      assert.ok(replacement);
      assert.equal(f.player.getCreationMenu(), replacement);
    }
    if (name === "shutdown") await open(f);
  });
});

test("an amount or text question cancels the wait even when answered immediately", async () => {
  for (const held of [true, false]) for (const number of [true, false]) await each(async t => {
    const f = await early(t);
    let answered = false;
    const action = { execute: () => { answered = true; } };
    if (number) {
      f.player.setEnteredAmountAction(action);
      sender(f).sendEnterAmountPrompt("How many?");
    } else {
      f.player.setEnteredSyntaxAction(action);
      sender(f).sendEnterInputPrompt("Who?");
    }
    if (held) h.tick(f);
    await send(f, number ? { type: "dialogue_amount", amount: 4 } : { type: "dialogue_input", value: "test" });
    assert.equal(answered, true);
    h.ticks(f, 8);
    assert.equal(f.menus.length, 0);
    await open(f);
  });
});

test("the occupied Inventory tab preserves an early Take through the pour", async t => {
  const f = await early(t);
  assert.equal(f.player.getInventory().getAmount(952), 1);
  await send(f, widget(161, 62));
  h.ticks(f, 8);
  assert.equal(f.menus.length, 1);
  await send(f, select);
  assert.deepEqual(counts(f), [1, 0]);
});

test("a lone iron or steel bar goes straight to its receipt exactly once", async t => {
  for (const iron of [0, 1]) {
    const f = smith(t, iron, 1 - iron);
    await h.dispatch(f, dispenser);
    assert.deepEqual(counts(f), [iron, 1 - iron]);
    assert.equal(f.menus.length, 0);
    assert.equal(h.shown(f)?.text, `You take one ${iron ? "iron" : "steel"} bar from the dispenser.`);
    await send(f, select);
    assert.deepEqual(counts(f), [iron, 1 - iron]);
    assert.equal(sender(f).getVarbit(iron ? 942 : 943), 0);
  }
});

test("one free slot still offers a stack, and no free slot leaves the last bar alone", async t => {
  for (const bars of [1, 2]) {
    const f = smith(t, bars, 0);
    f.player.getInventory().adds(952, bars === 1 ? 28 : 27);
    if (bars === 1) await h.dispatch(f, dispenser);
    else await open(f);
    assert.equal(sender(f).getVarbit(942), bars);
    assert.deepEqual(counts(f), [0, 0]);
  }
});

test("only an uninterrupted early click may collect the lone bar on cooling", async () => {
  for (const leave of [null, ...Object.values(waitExits)]) await each(async t => {
    const f = await early(t, 1);
    readyToTeleport(f);
    if (leave) await leave(f);
    h.ticks(f, 8);
    assert.deepEqual(counts(f), [leave ? 0 : 1, 0]);
    if (!leave) {
      assert.equal(f.menus.length, 0);
      assert.equal(h.shown(f)?.text, "You take one iron bar from the dispenser.");
    }
  });
});

const PRAYERS = 541, THICK_SKIN = 9, QUICK_PRAYER = 4;
const actions = {
  prayer: widget(PRAYERS, THICK_SKIN),
  "quick prayer": widget(PRAYERS, QUICK_PRAYER),
  "direct emote": { type: "emote", index: 0, loop: false },
};

function mainWindow(f, closed) {
  sender(f).sendInterface(392);
  sender(f).setBusyModal(true);
  assert.equal(f.player.getInterfaceId(), 392);
  assert.ok(sender(f).isBusyModal());
  if (closed) {
    f.player.setInterfaceId(-1);
    sender(f).setBusyModal(false);
  }
}

function checkWindow(f, closed) {
  assert.equal(f.player.getInterfaceId(), closed ? -1 : 392);
  assert.equal(sender(f).isBusyModal(), !closed);
}

for (const count of [2, 1]) {
  for (const closed of [false, true]) test("early Take " + count + " rejects an unrendered " + (closed ? "closed" : "open") + " window", async t => {
    const f = await early(t, count, true);
    mainWindow(f, closed);
    h.ticks(f, 8);
    assert.deepEqual(counts(f), [0, 0]);
    assert.equal(f.menus.length, 0);
    assert.equal(sender(f).getVarbit(942), count);
    checkWindow(f, closed);
  });

  for (const [name, packet] of Object.entries(actions)) test("early Take " + count + " expires on " + name, async t => {
    const f = await early(t, count);
    await send(f, packet);
    h.ticks(f, 8);
    assert.deepEqual(counts(f), [0, 0]);
    assert.equal(f.menus.length, 0);
    assert.equal(sender(f).getVarbit(942), count);
  });
}

for (const [name, packet] of Object.entries(actions)) test("open Take expires on " + name, async t => {
  const f = smith(t, 2, 0);
  await open(f);
  await send(f, packet);
  await send(f, select);
  assert.deepEqual(counts(f), [0, 0]);
  assert.equal(f.player.getCreationMenu(), null);
});

for (const closed of [false, true]) test("open Take rejects an unrendered " + (closed ? "closed" : "open") + " window", async t => {
  const f = smith(t, 2, 0);
  f.player.setPlayerBot(true);
  assert.ok(f.player.isUnwatchedBot());
  await open(f);
  mainWindow(f, closed);
  await send(f, select);
  assert.deepEqual(counts(f), [0, 0]);
  checkWindow(f, closed);
});

test("occupied Inventory preserves early lone collection", async t => {
  const f = await early(t, 1);
  assert.equal(f.player.getInventory().getAmount(952), 1);
  await send(f, widget(161, 62));
  h.ticks(f, 8);
  assert.deepEqual(counts(f), [1, 0]);
  assert.equal(f.menus.length, 0);
});

const chat = (162 << 16) | 568;
const resume = { type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 };
const busy = f => sender(f).getVarbit(12393);

test("early single iron cools on production and stays cool until Continue", async t => {
  const f = await early(t, 1);
  for (let i = 0; i < 6 && !sender(f).getVarbit(951); i++) h.tick(f);
  assert.equal(sender(f).getVarbit(951), 1);
  h.tick(f);
  assert.deepEqual(counts(f), [1, 0]);
  assert.equal(sender(f).getVarbit(936), 3);
  assert.equal(busy(f), 0);
  h.tick(f);
  assert.equal(busy(f), 1);
  await send(f, resume);
  assert.equal(busy(f), 0);
  assert.equal(sender(f).getVarbit(936), 0);
  assert.equal(h.shown(f), null);
});

const gloved = f => f.player.getEquipment().setItem(h.core.Equipment.HANDS_SLOT,
  new h.core.Item(h.core.ItemIdentifiers.ICE_GLOVES, 1));

// The bars cool on the later of the production tick and the tick after the smith's last step (779bb087 t2081-2082).
for (const count of [1, 3]) for (const hands of [true, false]) {
  test(count + " iron, " + (hands ? "cold gloves" : "bare hands") + ": cooling follows the smith's arrival", async () => {
    const seen = new Set();
    // Every click is on the empty dispenser, before production: the pouring one has no Take.
    for (let wait = 0; wait < 5; wait++) await each(async t => {
      const load = { item: 440, count, tiles: 0 };
      const f = smith(t, 0, 0, [1938, 4969, 0], [load]);
      load.tiles = 0; // the whole ride is still ahead
      if (hands) gloved(f);
      let step, produced, cooled, at = f.player.getLocation().clone();
      for (let tick = 0; tick < 26; tick++) {
        if (tick === wait) await f.connection.dispatch([dispenser]);
        h.worldTick(f);
        const now = f.player.getLocation();
        if (!now.equals(at)) step = tick;
        at = now.clone();
        // A lone bar is produced and taken on one tick, so read the ore that made it.
        if (produced === undefined && f.landed && !sender(f).getVarbit(951)) produced = tick;
        f.landed ||= sender(f).getVarbit(951) > 0;
        if (cooled === undefined && sender(f).getVarbit(936) === 3) cooled = tick;
      }
      assert.ok(step !== undefined && produced !== undefined);
      const arrival = step - produced;
      if (!hands) {
        assert.equal(cooled, produced + 18, "arrival " + arrival);
        assert.deepEqual(counts(f), [0, 0]);
        return;
      }
      seen.add(Math.max(arrival, -2));
      assert.equal(cooled - produced, Math.max(0, arrival + 1), "arrival " + arrival);
      assert.deepEqual(counts(f), [count === 1 ? 1 : 0, 0]);
      assert.equal(f.menus.length, count === 1 ? 0 : 1);
      assert.equal(sender(f).getVarbit(942), count === 1 ? 0 : count);
    });
    if (hands) assert.deepEqual([...seen].sort((a, b) => a - b), [-2, -1, 0, 1]);
  });
}

test("an early Take outlasts coal that lands ahead of its ore", async t => {
  const f = smith(t, 0, 0, undefined, [{ item: 453, count: 3, tiles: 2 }, { item: 440, count: 3, tiles: 0 }]);
  gloved(f);
  await h.dispatch(f, dispenser);
  h.ticks(f, 10);
  assert.equal(f.menus.length, 1);
  assert.equal(sender(f).getVarbit(943), 3);
  assert.deepEqual(counts(f), [0, 0]);
});

test("a gloved reply to an open menu is not lost to a later load's pour", async t => {
  const f = smith(t, 2, 0, undefined, [{ item: 440, count: 3, tiles: 0 }]);
  gloved(f);
  await open(f);
  for (let i = 0; i < 8 && sender(f).getVarbit(942) === 2; i++) h.tick(f);
  assert.equal(sender(f).getVarbit(942), 5);
  await send(f, { ...select, childIndex: 2 });
  assert.deepEqual(counts(f), [2, 0]);
  assert.equal(sender(f).getVarbit(942), 3);
  assert.equal(sender(f).getVarbit(936), 3);
});

test("menu busy continues through the receipt and ends on reopening Take", async t => {
  const f = smith(t, 1, 27);
  await open(f);
  h.tick(f);
  assert.equal(busy(f), 1);
  await send(f, select);
  assert.equal(busy(f), 1);
  assert.match(h.shown(f).text, /one iron/);
  f.menus.length = 0;
  await open(f);
  assert.equal(busy(f), 0);
  assert.equal(sender(f).getVarbit(936), 3);
  h.tick(f);
  assert.equal(busy(f), 1);
});

for (const packet of [resume, widget(229, 4)]) {
  test("queued " + packet.type + " cannot dismiss the replacement steel receipt", async t => {
    const f = smith(t, 26, 1);
    await open(f);
    await choose(f, 0, 26);
    assert.match(h.shown(f).text, /26 iron/);
    await f.connection.dispatch([packet]);
    require("../plugins/minigames/blastfurnace/Furnace.BlastFurnace")._test.takeBars({ player: f.player });
    const replacement = sender(f).getSubInterfaceAt(chat);
    f.connection.processTurnPackets();
    assert.equal(sender(f).getSubInterfaceAt(chat), replacement);
    assert.match(h.shown(f).text, /one steel/);
    await send(f, { ...packet });
    assert.equal(h.shown(f), null);
    assert.equal(sender(f).getVarbit(936), 0);
  });
}

test("new busy writes and replacement overlays outlive receipt cleanup", async t => {
  const f = smith(t, 0, 1);
  await h.dispatch(f, dispenser);
  h.tick(f);
  assert.equal(busy(f), 1);
  sender(f).sendConfig(3077, 1 << 16);
  sender(f).sendSubInterface(chat, 229, 0);
  const mount = sender(f).getSubInterfaceAt(chat);
  h.tick(f);
  assert.ok(mount);
  assert.equal(sender(f).getSubInterfaceAt(chat), mount);
  assert.equal(busy(f), 1);
});

test("leaving before collection cancels the queued choice", async t => {
  const f = smith(t, 2, 0);
  await open(f);
  await f.connection.dispatch([select]);
  f.player.requestLogout();
  f.connection.processTurnPackets();
  assert.deepEqual(counts(f), [0, 0]);
  h.core.World.process();
  assert.equal(f.player.isRegistered(), false);
});

test("a cancelled shutdown releases the receipt and allows another Take", async t => {
  const f = smith(t, 1, 2);
  await open(f);
  h.tick(f);
  await send(f, select);
  assert.equal(busy(f), 1);
  const { Server } = require("../dist/Server");
  const cancelled = new Error("cancel test shutdown");
  const log = console.error;
  t.mock.method(console, "error", (...args) => {
    if (!args.includes(cancelled)) log(...args);
  });
  let persisted = false;
  await Server.gracefulShutdown("test", "exit", { afterPersist() {
    persisted = true;
    throw cancelled;
  } });
  assert.ok(persisted);
  assert.equal(Server.isShuttingDown(), false);
  assert.equal(busy(f), 0);
  assert.equal(h.shown(f), null);
  f.menus.length = 0;
  await open(f);
  await send(f, select);
  assert.deepEqual(counts(f), [1, 1]);
});

test("a skillmulti reply queued before a replacement cannot operate it", async t => {
  const f = smith(t, 2, 0);
  await open(f);
  await f.connection.dispatch([select]);
  let made = 0;
  sender(f).sendCreationMenu(new h.core.CreationMenu("Other", [952], { execute: () => made++ }));
  f.connection.processTurnPackets();
  assert.equal(made, 0);
  await send(f, { ...select });
  assert.equal(made, 1);
  assert.deepEqual(counts(f), [0, 0]);
});

test("a receipt releases its own busy after a completed movement hold", async t => {
  const f = smith(t, 0, 1);
  await h.dispatch(f, dispenser);
  h.tick(f);
  assert.equal(busy(f), 1);
  f.player.getMovementQueue().setBlockMovement(true).setBlockMovement(false);
  h.tick(f);
  assert.equal(busy(f), 0);
  assert.equal(sender(f).getVarbit(936), 0);
  assert.equal(h.shown(f), null);
});

test("a queued Continue cannot release another busy writer during logout", async t => {
  const f = smith(t, 0, 1);
  await h.dispatch(f, dispenser);
  h.tick(f);
  assert.equal(busy(f), 1);
  await f.connection.dispatch([resume]);
  sender(f).sendVarbit(12393, 1);
  f.player.requestLogout();
  f.connection.processTurnPackets();
  assert.equal(busy(f), 1);
  h.core.World.process();
  assert.equal(f.player.isRegistered(), false);
});
