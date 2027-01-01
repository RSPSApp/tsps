"use strict";

const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const errors = [], log = console.error;
before(async () => {
  console.error = (...args) => { errors.push(args.join(" ")); log(...args); };
  h.key = "one_small_favour";
  await h.setup([[3284, 3212], [2549, 2972], [2465, 3500]], { definitions: true });
});
after(() => {
  try { h.teardown(); } finally { console.error = log; }
  assert.deepEqual(errors, []);
});

const widget = (groupId, childId) => ({ type: "widget_action", groupId, childId,
  widgetId: (groupId << 16) | childId, buttonNum: 1, opId: 1, slot: -1 });
const tile = ({ player }) => {
  const l = player.getLocation();
  return [l.getX(), l.getY(), l.getZ()];
};

async function dalbur(t, { stage = 0, quick = false, destination = 0, distance = 1, refused = false, logical = false } = {}) {
  const f = h.actor(t, { at: [3284, 3212 - distance, 0], done: ["grand_tree"], stage });
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  f.packets = [];
  session.sendClientPacket = packet => {
    f.packets.push([f.tick, packet]);
    return send(packet);
  };
  const pilot = h.spawn(f, 6089, [3284, 3212, 0]);
  pilot.getMovementQueue().setBlockMovement(true);
  f.player.getPacketSender().sendVarbit(9584, destination);
  h.ticks(f, 2);
  if (logical) f.player.setPlayerBot(true);
  await f.connection.dispatch([{ type: "npc_option", index: pilot.getIndex(), clickType: quick ? 4 : 1 }]);
  for (let i = 0; i < 10 && f.player.getInterfaceId() !== 138; i++) h.tick(f);
  assert.equal(f.player.getInterfaceId(), refused ? -1 : 138);
  return f;
}

async function choose(f, child) {
  await f.connection.dispatch([widget(138, child)]);
  f.connection.processTurnPackets();
}

for (const quick of [false, true]) {
  test(`Feldip Hills via ${quick ? "Glider-to" : "138:21"} opens at One Small Favour 200 (script 1288)`, async (t) => {
    for (const stage of [195, 200]) {
      const f = await dalbur(t, { stage, quick, refused: quick && stage === 195, destination: 5 });
      if (!quick) await choose(f, 21);
      h.ticks(f, 5);
      if (stage === 195) assert.deepEqual(tile(f), [3284, 3211, 0]);
      else {
        const [x, y, z] = tile(f);
        assert.ok(Math.abs(x - 2549) <= 1 && Math.abs(y - 2972) <= 1 && z === 0);
        assert.equal(f.player.getAttribute("gnome-gliders:multinpc-dest"), 5);
      }
    }
  });
}

function checkFeldipPilot(player, landed) {
  const sender = player.getPacketSender();
  assert.equal(sender.getVarbit(9576), landed ? 1 : 0);
  assert.equal(sender.getVarbit(9575), landed ? 5 : 0);
  assert.equal(player.getAttribute("gnome-gliders:multinpc-dest") ?? null, landed ? 5 : null);
}

for (const quick of [false, true]) {
  const route = quick ? "Quick" : "Map";
  test(route + " leaves the Feldip pilot unchanged on cancellation before landing", async t => {
    const f = await dalbur(t, { stage: 200, quick, destination: 5 });
    if (!quick) await choose(f, 21);
    h.PM.emitServerShutdown({});
    h.ticks(f, 4);
    assert.deepEqual(tile(f), [3284, 3211, 0]);
    checkFeldipPilot(f.player, false);
  });

  test(route + " switches the Feldip pilot only at +4 on a completed flight", async t => {
    const f = await dalbur(t, { stage: 200, quick, destination: 5 });
    if (!quick) await choose(f, 21);
    for (let tick = 0; tick < 4; tick++) {
      checkFeldipPilot(f.player, false);
      h.tick(f);
    }
    checkFeldipPilot(f.player, true);
  });

  for (const stage of [200, 285]) for (const step of [1, 3]) for (const interruption of ["dialogue", "shutdown"]) {
    test(`${route} first Feldip arrival at stage ${stage} allows return after ${interruption} at +${step}`, async t => {
      const f = await dalbur(t, { stage, quick, destination: 5 });
      if (!quick) await choose(f, 21);
      h.ticks(f, step);
      assert.deepEqual(tile(f), [2549, 2972, 0]);
      const pilot = h.spawn(f, 1359, [2549, 2973, 0]);
      pilot.getMovementQueue().setBlockMovement(true);
      assert.equal(pilot.getContentId(f.player), 7516);
      if (interruption === "dialogue") {
        const visible = windows.dialogue(f, f.player.getPacketSender());
        h.tick(f);
        assert.ok(visible());
        await h.continueLine(f);
        assert.ok(!visible());
      } else {
        h.PM.emitServerShutdown({});
      }
      assert.equal(f.player.getInterfaceId(), -1);
      assert.equal(pilot.getContentId(f.player), 7517);
      checkFeldipPilot(f.player, true);
      await f.connection.dispatch([{ type: "npc_option", index: pilot.getIndex(), clickType: 1 }]);
      for (let i = 0; i < 10 && f.player.getInterfaceId() !== 138; i++) h.tick(f);
      assert.equal(f.player.getInterfaceId(), 138);
      assert.equal(f.player.getAttribute("gnome-gliders:origin"), 5);
    });
  }
}

const { encodeVarp, encodeVarbit, encodeWidgetSetHidden, encodeWidgetRunScript, encodeWidgetSetText, encodeWidgetOpenSub } = require("../dist/net/protocol/ClientProtocol");
for (const quick of [false, true]) {
  test(`${quick ? "Quick" : "Map"} flight clears the health overlay and fade message on both fades`, async (t) => {
    const f = await dalbur(t, { quick });
    if (!quick) await choose(f, 4);
    const start = f.tick;
    h.tick(f);
    assert.deepEqual(tile(f), [2465, 3500, 3]);
    h.ticks(f, 3);
    const ticks = expected => f.packets.filter(([, p]) => p.equals(expected)).map(([when]) => when - start);
    assert.deepEqual(ticks(encodeWidgetSetHidden((303 << 16) | 5, true)), [0, 3]);
    assert.deepEqual(ticks(encodeWidgetRunScript(2249, [(303 << 16) | 1])), [0, 3]);
    assert.deepEqual(ticks(encodeWidgetSetText((174 << 16) | 4, "")), [0, 3]);
    for (const [tick, from, to] of [[0, 255, 0], [3, 0, 255]]) {
      assert.deepEqual(ticks(encodeWidgetOpenSub((161 << 16) | 1, 174, 1, {
        postScripts: [{ scriptId: 948, args: [1512708, from, 1512708, to, 20] }],
      })), [tick]);
    }
    assert.equal(f.player.getInterfaceId(), -1);
  });
}

const hidden = encodeWidgetSetHidden((303 << 16) | 5, true);
const opened = encodeWidgetRunScript(2376, [0, 2, 4, 5, 8, 10, 21, 14, 15, 16, 9, 6, 7, 12, 19, 20, 17, 18, 3]
  .map(child => (303 << 16) | child));
const count = (f, packet) => f.packets.filter(([, p]) => p.equals(packet)).length;

for (const quick of [false, true]) {
  const route = quick ? "Quick" : "Map";
  test(route + " sends the recorded health packets at takeoff", async t => {
    const f = await dalbur(t, { quick });
    if (!quick) await choose(f, 4);
    const start = f.tick;
    h.ticks(f, 4);
    for (const packet of [encodeVarp(1683, -1), ...[6099, 6100, 12401].map(id => encodeVarbit(id, 0))]) {
      assert.deepEqual(f.packets.filter(([, p]) => p.equals(packet)).map(([tick]) => tick - start), quick ? [] : [0]);
    }
    assert.equal(count(f, hidden), 2);
  });

  test(route + " preserves a new health bar through the return fade or cancellation", async t => {
    for (const cancel of [false, true]) for (const step of [0, 1, 2]) {
      const f = await dalbur(t, { quick });
      if (!quick) await choose(f, 4);
      h.ticks(f, step);
      assert.equal(count(f, hidden), 1);
      const { player } = f;
      h.PM.emitCustomEvent("boss-hud:show", { player, npcId: 123, current: 88, maximum: 99 });
      if (cancel) player.getPacketSender().mountSubInterface((161 << 16) | 1, 174, 1);
      f.packets.length = 0;
      h.ticks(f, 5);
      assert.equal(count(f, hidden), 0);
      h.PM.emitCustomEvent("boss-hud:reopen", { player });
      h.PM.emitCustomEvent("boss-hud:update", { player, current: 77 });
      assert.equal(count(f, opened), 1);
      assert.equal(count(f, encodeVarbit(6099, 77)), 1);
    }
  });
}

const { CreationMenu } = require("../dist/game/model/menu/CreationMenu");
const MAIN = (161 << 16) | 16, FADE = (161 << 16) | 1, PACK = (161 << 16) | 62;
const send = async (f, packet) => {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
};
const windows = {
  bank: (f, s) => { f.player.getBank(0).open(); return () => s.isSubInterfaceOpen(12); },
  creation: (f, s) => {
    s.sendCreationMenu(new CreationMenu("Make?", [882], { execute() {} }));
    return () => s.isSubInterfaceOpen(270) && f.player.getCreationMenu() != null;
  },
  dialogue: (f, s) => { h.core.StatementDialogue.send(f.player, "Another box."); return () => s.getChatboxGroupId() === 229; },
  modal: (f, s) => { s.sendSubInterface(MAIN, 94, 0); return () => s.isSubInterfaceOpen(94); },
  submodal: (f, s) => { s.sendSubInterface(MAIN, 94, 3); return () => s.isSubInterfaceOpen(94); },
  busy: (f, s) => { s.sendSubInterface(MAIN, 84, 0).setBusyModal(true); return () => s.isBusyModal(); },
  overlay: (f, s) => {
    const replacement = s.mountSubInterface(FADE, 174, 1);
    return () => s.getSubInterfaceAt(FADE) === replacement;
  },
};
for (const amount of [true, false]) for (const answered of [true, false]) {
  windows[(amount ? "amount" : "text") + (answered ? " answered" : " pending")] = async (f, s) => {
    let count = 0;
    const action = { execute() { count++; } };
    if (amount) {
      f.player.setEnteredAmountAction(action);
      s.sendEnterAmountPrompt("How many?");
    } else {
      f.player.setEnteredSyntaxAction(action);
      s.sendEnterInputPrompt("Name?");
    }
    if (answered) await send(f, amount ? { type: "dialogue_amount", amount: 5 } : { type: "dialogue_input", value: "oak" });
    return () => answered ? count === 1 && !s.hasInputPrompt() : s.hasInputPrompt();
  };
}

const exits = {
  death: ({ player }) => { player.setHitpoints(0); player.appendDeath(); },
  logout: ({ player }) => {
    const username = player.getUsername();
    h.PM.emitPlayerDisconnect({ player, username, source: "removed" });
    h.PM.emitPlayerLogout({ player, username });
  },
  moved: ({ player }) => player.moveTo(new h.core.Location(3200, 3200, 0)),
  sameTile: ({ player }) => player.moveTo(player.getLocation().clone()),
  force: ({ player }) => h.core.TaskManager.submit(new h.core.ForceMovementTask(player, 5,
    new h.core.ForceMovement(player.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 150, 1, 819))),
  teleport: ({ player }) => h.core.TeleportHandler.teleport(player, new h.core.Location(3200, 3200, 0), h.core.TeleportType.NORMAL, false),
};
const clicks = {
  escape: { type: "interface_close" },
  orb: { type: "varp_transmit", varpId: 173, value: 1 },
  emote: widget(216, 2),
  inventory: widget(161, 62),
  spell: widget(218, 26),
  tablet: { type: "inventory_action", widgetId: 149 << 16, slot: 0, itemId: 8007, option: "Break" },
  walk: { type: "move", worldX: 3285, worldY: 3211, modifierFlags: 0, run: false },
  move: { type: "move", worldX: 3289, worldY: 3211, modifierFlags: 0, run: true },
};

async function phase(t, quick, step) {
  const f = await dalbur(t, { quick });
  if (!quick && step >= 0) await choose(f, 4);
  h.ticks(f, step < 0 ? 1 : step);
  return f;
}

function clear(f, name) {
  const s = f.player.getPacketSender();
  assert.ok(!s.isSubInterfaceOpen(138), name);
  assert.ok(!f.player.getAttribute("gnome-gliders:flying"), name);
  assert.equal(f.player.getAttribute("gnome-gliders:origin"), null, name);
  if (name !== "overlay") assert.ok(!s.getSubInterfaceAt(FADE), name);
}

for (const quick of [false, true]) for (const step of quick ? [0, 1, 2, 3] : [-1, 0, 1, 2, 3]) {
  const label = step < 0 ? "Open map" : (quick ? "Quick" : "Map") + " +" + step;
  test(label + " leaves replacement windows and prompts intact", async t => {
    for (const [name, open] of Object.entries(windows)) {
      if (step < 0 && name === "overlay") continue;
      const f = await phase(t, quick, step), s = f.player.getPacketSender(), at = tile(f);
      f.packets.length = 0;
      const kept = await open(f, s);
      if (step < 0) await choose(f, 4);
      h.ticks(f, 6);
      assert.ok(kept(), name);
      clear(f, name);
      assert.deepEqual(tile(f), at, name);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, name);
      if (name === "busy" || name === "bank") assert.equal(count(f, encodeVarbit(12393, 0)), 0, name);
    }
  });
  test(label + " stops on displacement, death, logout or shutdown", async t => {
    for (const [name, interrupt] of Object.entries({ ...exits, shutdown: () => h.PM.emitServerShutdown({}) })) {
      const f = await phase(t, quick, step), before = f.player.getAttribute("gnome-gliders:previous");
      interrupt(f);
      if (name === "shutdown") clear(f, name);
      if (step < 0) await choose(f, 4);
      h.ticks(f, 8);
      clear(f, name);
      assert.equal(f.player.getAttribute("gnome-gliders:previous"), before, name);
      if (step <= 0) assert.notEqual(tile(f)[2], 3, name);
      if (name === "moved") assert.deepEqual(tile(f), [3200, 3200, 0]);
      if (name === "shutdown") {
        assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
        f.player.moveTo(new h.core.Location(3284, 3211, 0));
        h.ticks(f, 2);
        await send(f, { type: "npc_option", index: f.npcs[0].getIndex(), clickType: 1 });
        h.ticks(f, 2);
        assert.equal(f.player.getInterfaceId(), 138);
        await choose(f, 4);
        h.ticks(f, 5);
        assert.equal(tile(f)[2], 3);
      }
    }
  });
  test(label + " handles client clicks without losing Inventory", async t => {
    if (step < 0) {
      const f = await phase(t, quick, step), s = f.player.getPacketSender();
      const pack = s.mountSubInterface(PACK, 149, 1);
      const kept = await windows["amount answered"](f, s);
      await choose(f, 4);
      h.ticks(f, 5);
      assert.ok(kept());
      assert.equal(s.getSubInterfaceAt(PACK), pack);
      assert.equal(tile(f)[2], 0);
      clear(f, "stale");
    }
    for (const [name, packet] of Object.entries(clicks)) {
      const f = await phase(t, quick, step), s = f.player.getPacketSender();
      const inventory = s.mountSubInterface(PACK, 149, 1);
      for (const [id, n] of [[8007, 1], [563, 1], [556, 3], [554, 1]]) f.player.getInventory().adds(id, n);
      f.player.getSkillManager().setMaxLevels(h.core.Skill.MAGIC, 60);
      f.player.getSkillManager().setCurrentLevel(h.core.Skill.MAGIC, 60, false);
      await send(f, packet);
      if (step >= 0) assert.equal(f.player.getInterfaceId(), 138, name);
      h.ticks(f, 8);
      assert.equal(s.getSubInterfaceAt(PACK), inventory, name);
      if (step < 0) {
        if (f.player.getInterfaceId() === 138) {
          f.player.moveTo(f.player.getLocation().clone());
          await choose(f, 4);
        }
        await choose(f, 4);
        h.ticks(f, 5);
        assert.notEqual(tile(f)[2], 3, name);
      } else {
        assert.equal(tile(f)[2], 3, name);
        assert.equal(f.player.getInventory().getAmount(8007), 1, name);
      }
      clear(f, name);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, name);
    }
  });
}

test("A second pilot click from a distance works after another player leaves the map", async t => {
  for (const distance of [2, 3, 5]) {
    const first = await dalbur(t);
    const second = await dalbur(t, { distance });
    await choose(first, 4);
    first.player.getBank(0).open();
    await choose(first, 4);
    await choose(second, 4);
    await choose(second, 10);
    h.ticks(second, 5);
    assert.ok(first.player.getPacketSender().isSubInterfaceOpen(12));
    assert.equal(tile(first)[2], 0);
    assert.equal(tile(second)[2], 3);
    clear(first, "first");
    clear(second, "second");
  }
});

test("A replaced movement hold survives cancellation and a revoked unlock prevents arrival", async t => {
  const f = await dalbur(t, { stage: 200 });
  await choose(f, 21);
  h.quest().setStage(f.player, 195);
  f.player.getMovementQueue().setBlockMovement(true);
  h.ticks(f, 5);
  assert.deepEqual(tile(f), [3284, 3211, 0]);
  assert.ok(f.player.getMovementQueue().isMovementBlocked());
  clear(f, "unlock");
});

const busyPackets = f => f.packets.flatMap(([, p]) =>
  [0, 1].filter(value => p.equals(encodeVarbit(12393, value))));

for (const quick of [false, true]) {
  const route = quick ? "Quick" : "Map";
  test(route + " keeps busy through teleport handoff until teleport releases it", async t => {
    for (const step of [0, 1, 2, 3]) {
      const f = await phase(t, quick, step);
      f.packets.length = 0;
      exits.teleport(f);
      assert.deepEqual(busyPackets(f), [1]);
      assert.equal(count(f, encodeVarp(153, -1)), 1);
      h.tick(f);
      assert.deepEqual(busyPackets(f), [1]);
      h.ticks(f, 7);
      assert.deepEqual(busyPackets(f), [1, 0]);
      assert.deepEqual(tile(f), [3200, 3200, 0]);
    }
  });

  test(route + " leaves a replacement journey and map intact but releases its own on cancellation", async t => {
    for (const journey of [7, 147464, null]) {
      const f = await phase(t, quick, 1), s = f.player.getPacketSender();
      f.packets.length = 0;
      if (journey == null) s.sendInterfaceRemoval();
      else s.sendConfig(153, journey).sendInterface(138);
      const replacement = s.getSubInterfaceAt(MAIN);
      h.ticks(f, 5);
      assert.equal(s.getSubInterfaceAt(MAIN), replacement);
      assert.equal(f.player.getInterfaceId(), journey == null ? -1 : 138);
      assert.equal(s.getVarp(153), journey ?? -1);
      assert.deepEqual(busyPackets(f), journey == null ? [0] : []);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    }
  });

  test(route + " only releases asserted busy and flushes pending releases on shutdown", async t => {
    for (const step of [0, 1]) {
      const f = await phase(t, quick, step);
      const asserted = busyPackets(f).includes(1);
      f.packets.length = 0;
      f.player.getPacketSender().sendInterfaceRemoval();
      assert.deepEqual(busyPackets(f), []);
      h.PM.emitServerShutdown({});
      assert.deepEqual(busyPackets(f), asserted ? [0] : []);
      h.tick(f);
      assert.deepEqual(busyPackets(f), asserted ? [0] : []);
    }
  });

  test(route + " accepts an unrendered map only for its original logical session", async t => {
    for (const replace of [false, true]) {
      const f = await dalbur(t, { quick, logical: true });
      assert.equal(f.player.getPacketSender().getSubInterfaceAt(MAIN), undefined);
      if (!quick) await choose(f, 4);
      if (replace) f.player.setInterfaceId(-1).setInterfaceId(138);
      h.ticks(f, 6);
      assert.deepEqual(tile(f), replace ? [3284, 3211, 0] : [2465, 3500, 3]);
      assert.equal(f.player.getInterfaceId(), replace ? 138 : -1);
    }
    const f = await phase(t, quick, 0), s = f.player.getPacketSender();
    s.closeSubInterfaceMount(s.getSubInterfaceAt(MAIN));
    h.ticks(f, 6);
    assert.deepEqual(tile(f), [3284, 3211, 0]);
    clear(f, "removed");
  });
}

for (const quick of [false, true]) {
  test((quick ? "Quick" : "Map") + " sizes the main window immediately before opening 138", async t => {
    const f = await dalbur(t, { quick });
    const size = encodeWidgetRunScript(2524, [-1, -1]);
    const open = encodeWidgetOpenSub(MAIN, 138, 0);
    const index = f.packets.findIndex(([, p]) => p.equals(open));
    assert.ok(index > 0);
    assert.deepEqual(f.packets[index - 1], [f.packets[index][0], size]);
    assert.equal(count(f, size), 1);
  });
}

for (const type of ["widget_action", "dialogue_continue"]) {
  test(type + " queued on an old map cannot select a destination on the next map", async t => {
    const f = await dalbur(t), { player } = f, sender = player.getPacketSender();
    const old = sender.getSubInterfaceAt(MAIN);
    const click = type === "widget_action" ? widget(138, 4) : { type, widgetId: (138 << 16) | 4, childIndex: -1 };
    await f.connection.dispatch([click]);
    const npc = f.npcs[0];
    h.PM.emitNpcInteraction({ player, npc, definition: npc.getCurrentDefinition(player), clickType: 1, handled: false });
    assert.notEqual(sender.getSubInterfaceAt(MAIN), old);
    f.connection.processTurnPackets();
    h.ticks(f, 5);
    assert.equal(player.getInterfaceId(), 138);
    assert.deepEqual(tile(f), [3284, 3211, 0]);
    await choose(f, 4);
    h.ticks(f, 5);
    assert.equal(tile(f)[2], 3);
  });
}

for (const type of ["widget_action", "dialogue_continue"]) {
  for (const active of [true, false]) {
    test(type + " idle map expires on " + (active ? "active" : "released") + " movement lock", async t => {
      const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
      const f = await dalbur(t), { player } = f;
      const click = type === "widget_action" ? widget(138, 4) : { type, widgetId: (138 << 16) | 4, childIndex: -1 };
      await f.connection.dispatch([click]);
      const task = runner.run({ player }, [{ wait: 10 }], { busyVarbit: false });
      assert.ok(player.getMovementQueue().isMovementBlocked());
      if (active) {
        // The idle map must expire even before the queued choice is processed.
        h.core.TaskManager.process();
        assert.equal(player.getInterfaceId(), -1);
      } else task.finish(false);
      f.connection.processTurnPackets();
      h.ticks(f, 6);
      assert.deepEqual(tile(f), [3284, 3211, 0]);
      assert.equal(player.getMovementQueue().isMovementBlocked(), active);
      if (active) task.finish(false);
      await h.talk(f, f.npcs[0], 1);
      assert.equal(player.getInterfaceId(), 138);
      await send(f, click);
      h.ticks(f, 6);
      assert.equal(tile(f)[2], 3);
    });
  }
}

function cancelledForce(player) {
  player.setForceMovement(new h.core.ForceMovement(player.getLocation().clone(),
    new h.core.Location(1, 0, 0), 0, 150, 1, 819));
  player.setForceMovement(null);
}

for (const quick of [false, true]) {
  const route = quick ? "Quick" : "Map";
  for (const [reason, stop] of Object.entries({
    departure: player => player.setRemovingNow(),
    "cancelled forced movement": cancelledForce,
  })) test(route + " cannot outlive " + reason, async t => {
    for (const step of quick ? [0, 1, 2, 3] : [-1, 0, 1, 2, 3]) {
      const f = await phase(t, quick, step), at = tile(f);
      const before = f.player.getAttribute("gnome-gliders:previous");
      stop(f.player);
      if (step < 0) await choose(f, 4);
      h.ticks(f, 5);
      clear(f, reason);
      assert.deepEqual(tile(f), at);
      assert.equal(f.player.getAttribute("gnome-gliders:previous"), before);
    }
  });

  test(route + " cannot release a competing busy write, including a deferred close", async t => {
    for (const step of [0, 1, 2, 3]) for (const deferred of [false, true]) {
      const f = await phase(t, quick, step), sender = f.player.getPacketSender();
      if (deferred) sender.sendInterfaceRemoval();
      sender.sendVarbit(12393, 1);
      f.packets.length = 0;
      h.ticks(f, 6);
      assert.deepEqual(busyPackets(f), []);
      assert.equal(sender.getVarbit(12393), 1);
      clear(f, "busy");
    }
  });

  test(route + " does not displace an atmosphere layer at takeoff", async t => {
    const f = await dalbur(t), sender = f.player.getPacketSender();
    const layer = sender.mountSubInterface(FADE, 174, 1);
    if (quick) {
      sender.sendInterfaceRemoval();
      await send(f, { type: "npc_option", index: f.npcs[0].getIndex(), clickType: 4 });
    } else await choose(f, 4);
    h.ticks(f, 6);
    assert.equal(sender.getSubInterfaceAt(FADE), layer);
    assert.deepEqual(tile(f), [3284, 3211, 0]);
    assert.ok(!f.player.getAttribute("gnome-gliders:flying"));
  });
}

test("White Wolf recording: 138:26 closes only the idle map, in the click turn", async t => {
  const f = await phase(t, false, -1);
  const sender = f.player.getPacketSender();
  f.packets.length = 0;
  await choose(f, 26);
  clear(f, "close button");
  assert.equal(f.player.getInterfaceId(), -1);
  assert.deepEqual(busyPackets(f), [0]);
  await choose(f, 4);
  h.ticks(f, 5);
  assert.deepEqual(tile(f), [3284, 3211, 0]);
  assert.equal(sender.getVarbit(12393), 0);
});

test("a queued 138:26 cannot close a newer map or stop a held flight", async t => {
  const f = await dalbur(t), { player } = f, npc = f.npcs[0];
  const sender = player.getPacketSender(), old = sender.getSubInterfaceAt(MAIN);
  await f.connection.dispatch([widget(138, 26)]);
  h.PM.emitNpcInteraction({ player, npc, npcId: npc.getId(), npcIndex: npc.getIndex(), clickType: 1, handled: false });
  const replacement = sender.getSubInterfaceAt(MAIN);
  assert.notEqual(replacement, old);
  f.connection.processTurnPackets();
  assert.equal(sender.getSubInterfaceAt(MAIN), replacement);
  await f.connection.dispatch([widget(138, 4), widget(138, 26)]);
  h.ticks(f, 5);
  assert.deepEqual(tile(f), [2465, 3500, 3]);
});
