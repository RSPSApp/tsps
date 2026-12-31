const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeWidgetRunScript, encodeWidgetSetHidden, encodeWidgetSetText, encodeWidgetOpenSub,
  encodeSound, encodeVarbit, encodeVarp } = require("../dist/net/protocol/ClientProtocol");
require("./helpers/clean-hook-log.cjs");

before(async () => {
  h.key = "twilights_promise";
  await h.setup([[1696, 3141], [1437, 3171], [3281, 3413]], { definitions: true });
});
after(() => h.teardown());

const FADE = (161 << 16) | 1, MAIN = (161 << 16) | 16;
const widget = (groupId, childId, slot = -1) => ({ type: "widget_action", groupId, childId,
  widgetId: (groupId << 16) | childId, buttonNum: 1, opId: 1, slot });
async function send(f, packet) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
}
const pick = f => send(f, widget(874, 12, 1));
const at = f => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const ticksOf = (f, packet) => f.packets.filter(([, bytes]) => bytes.equals(packet)).map(([tick]) => tick - f.start);

async function map(t, logical = false, distance = 1, approachOnly = false) {
  const f = h.actor(t, { at: [1697, 3141 - distance, 0], items: [995], done: ["children_of_the_sun", "twilights_promise"] });
  const { player } = f;
  h.PM.emitCustomEvent("quetzal:unlock", { player });
  const bird = h.spawn(f, 13355, [1696, 3141, 0]);
  bird.getMovementQueue().setBlockMovement(true);
  h.ticks(f, 2);
  if (logical) player.setPlayerBot(true);
  f.s = player.getPacketSender();
  const session = player.getSession(), post = session.sendClientPacket.bind(session);
  f.packets = [];
  session.sendClientPacket = packet => {
    f.packets.push([f.tick, packet]);
    return post(packet);
  };
  const clickType = bird.getCurrentDefinition(player).getActions().indexOf("Travel") + 1;
  assert.ok(clickType);
  await f.connection.dispatch([{ type: "npc_option", index: bird.getIndex(), clickType }]);
  if (approachOnly) { f.connection.processTurnPackets(); return f; }
  for (let i = 0; i < 12 && player.getInterfaceId() !== 874; i++) h.tick(f);
  assert.equal(player.getInterfaceId(), 874);
  h.tick(f);
  assert.equal(f.s.getVarbit(12393), 1);
  f.start = f.tick;
  return f;
}

const blank = encodeWidgetSetText((174 << 16) | 4, "");
const hide = encodeWidgetSetHidden((303 << 16) | 5, true);
const clear = encodeWidgetRunScript(2249, [(303 << 16) | 1]);

test("Renu sends the recorded message, fade and health display packets in order", async t => {
  const f = await map(t);
  await pick(f);
  h.ticks(f, 7);
  assert.deepEqual(at(f), [1437, 3171]);
  for (const packet of [blank, hide, clear]) assert.deepEqual(ticksOf(f, packet), [0, 5]);
  for (const packet of [encodeVarp(1683, -1), ...[6099, 6100, 12401].map(id => encodeVarbit(id, 0))]) {
    assert.deepEqual(ticksOf(f, packet), [0]);
  }
  for (const [tick, from, to] of [[0, 255, 0], [5, 0, 255]]) {
    const fade = encodeWidgetOpenSub(FADE, 174, 1, { postScripts: [{ scriptId: 948, args: [0, from, 0, to, 50] }] });
    const order = [blank, fade, hide, clear].map(packet => f.packets.findIndex(([when, bytes]) => when === tick + f.start && bytes.equals(packet)));
    assert.ok(order[0] >= 0 && order.slice(1).every((index, i) => index > order[i]));
  }
  assert.equal(f.s.getSubInterfaceAt(FADE) == null, true);
});

test("prior and replacement fades and boss bars keep their owners", async t => {
  for (const step of [-1, 0, 3, 5]) for (const bar of [false, true]) {
    const f = await map(t);
    const { player, s } = f;
    if (step >= 0) { await pick(f); h.ticks(f, step); }
    let mount;
    if (bar) h.PM.emitCustomEvent("boss-hud:show", { player, npcId: 123, current: 88, maximum: 99 });
    else mount = s.mountSubInterface(FADE, 174, 1);
    f.packets.length = 0;
    if (step < 0) await pick(f);
    h.ticks(f, 8);
    if (bar) {
      assert.deepEqual(ticksOf(f, hide), []);
      assert.deepEqual(ticksOf(f, clear), []);
      h.PM.emitCustomEvent("boss-hud:update", { player, current: 77 });
      assert.equal(s.getVarbit(6099), 77);
    } else {
      assert.equal(s.getSubInterfaceAt(FADE), mount);
      assert.deepEqual(ticksOf(f, blank), []);
    }
  }
});

const { Server } = require("../dist/Server");
const { GameConstants } = require("../dist/game/GameConstants");
const { CreationMenu } = require("../dist/game/model/menu/CreationMenu");
async function stopCalledOff() {
  const saves = GameConstants.PLAYER_PERSISTENCE, { refusedAtShutdown } = saves, { error } = console;
  let refused = 0;
  saves.refusedAtShutdown = async () => { refused++; throw new Error("test flush failure"); };
  console.error = (...args) => { if (!String(args[0]).startsWith("[shutdown] Persistence failed")) error(...args); };
  try { await Server.gracefulShutdown("test"); }
  finally { saves.refusedAtShutdown = refusedAtShutdown; console.error = error; }
  assert.deepEqual([refused, Server.isShuttingDown()], [1, false]);
}

const away = () => new h.core.Location(3222, 3218, 0);
function exits() {
  const cases = {
    death: ({ player }) => { player.setHitpoints(0); player.appendDeath(); },
    logout: ({ player }) => player.onLogout(),
    sameTile: ({ player }) => player.moveTo(player.getLocation().clone()),
    moved: ({ player }) => player.moveTo(away()),
    forced: ({ player }) => h.core.TaskManager.submit(new h.core.ForceMovementTask(player, 5,
      new h.core.ForceMovement(player.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 150, 1, 819))),
    shutdown: stopCalledOff,
  };
  for (const [key, type] of Object.entries(h.core.TeleportType)) {
    if (type instanceof h.core.TeleportType) cases[key] = ({ player }) => h.core.TeleportHandler.teleport(player, away(), type, false);
  }
  assert.ok(cases.ANCIENT && cases.PURO_PURO);
  return cases;
}

function interruptions() {
  const orb = h.core.CacheDefinitions.getComponentId("orbs:prayerbutton");
  const actions = {
    walk: f => send(f, { type: "move", worldX: 1698, worldY: 3140, modifierFlags: 0 }),
    same: f => send(f, { type: "move", worldX: 1697, worldY: 3140, modifierFlags: 0 }),
    escape: f => send(f, { type: "interface_close" }),
    prayer: f => send(f, widget(541, 9)),
    quick: f => send(f, widget(orb >>> 16, orb & 65535)),
    emote: f => send(f, { type: "emote", index: 0 }),
    bank: ({ player }) => { player.getBank(0).open(); return () => player.getInterfaceId() === 12; },
    modal: ({ s }) => { s.sendSubInterface(MAIN, 94, 0); return () => s.isSubInterfaceOpen(94); },
    creation: ({ s }) => {
      s.sendCreationMenu(new CreationMenu("Make?", [882], { execute() {} }));
      return () => s.getSubInterfaceAt((162 << 16) | 568)?.groupId === 270;
    },
  };
  for (const amount of [false, true]) for (const answer of [false, true]) {
    actions[(amount ? "amount" : "text") + (answer ? " answered" : " held")] = async f => {
      let count = 0;
      const action = { execute() { count++; } };
      if (amount) { f.player.setEnteredAmountAction(action); f.s.sendEnterAmountPrompt("How many?"); }
      else { f.player.setEnteredSyntaxAction(action); f.s.sendEnterInputPrompt("Name?"); }
      if (answer) await send(f, amount ? { type: "dialogue_amount", amount: 5 } : { type: "dialogue_input", value: "oak" });
      return () => answer ? count === 1 : f.s.hasInputPrompt();
    };
  }
  return actions;
}

test("a covered or interrupted map rejects even a same-turn stale destination", async t => {
  for (const [name, interrupt] of Object.entries({ ...interruptions(), ...exits() })) {
    const f = await map(t);
    const kept = await interrupt(f);
    await pick(f);
    h.ticks(f, 14);
    assert.equal(f.s.getVarbit(9950), 0, name);
    assert.notEqual(f.player.getInterfaceId(), 874, name);
    if (typeof kept === "function") assert.ok(kept(), name);
    if (name !== "bank") assert.equal(f.s.getVarbit(12393), 0, name);
  }
});

test("logical and mounted maps keep occupied Inventory usable and reject replacement maps", async t => {
  for (const logical of [false, true]) for (const replace of [false, true]) {
    const f = await map(t, logical, 3);
    assert.equal(f.player.getInventory().get(0).getId(), 995);
    await send(f, widget(161, 62, 0));
    h.tick(f);
    assert.equal(f.player.getInterfaceId(), 874);
    if (replace) {
      f.player.setInterfaceId(-1).setInterfaceId(874);
      if (!logical) f.s.sendSubInterface(MAIN, 874, 0);
    }
    await pick(f);
    h.ticks(f, 8);
    assert.equal(f.s.getVarbit(9950), replace ? 0 : 2);
    assert.equal(f.player.getInterfaceId(), replace ? 874 : -1);
  }
});

for (const scenario of ["Travel with map open", "Travel with map closed", "reopen before processing"]) {
  test("queued map pick cannot use a replacement after " + scenario, async t => {
    const f = await map(t), { player, s, connection } = f;
    const original = s.getSubInterfaceAt(MAIN);
    assert.equal(original.groupId, 874);
    const click = widget(874, 12, 1);
    if (scenario === "reopen before processing") {
      await connection.dispatch([click]);
      h.PM.emitCustomEvent("quetzal:open", { player });
    } else {
      if (scenario === "Travel with map closed") {
        await send(f, { type: "interface_close" });
        assert.equal(s.getSubInterfaceAt(MAIN), undefined);
      }
      const bird = f.npcs[0];
      const clickType = bird.getCurrentDefinition(player).getActions().indexOf("Travel") + 1;
      assert.ok(clickType);
      await connection.dispatch([{ type: "npc_option", index: bird.getIndex(), clickType }, click]);
    }
    connection.processTurnPackets();
    assert.equal(s.getVarbit(9950), 0);
    const replacement = s.getSubInterfaceAt(MAIN);
    assert.equal(replacement.groupId, 874);
    assert.notEqual(replacement, original);
    h.ticks(f, 8);
    assert.equal(s.getSubInterfaceAt(MAIN), replacement);
    assert.equal(s.getVarbit(9950), 0);
    assert.deepEqual(at(f), [1697, 3140]);
    const wings = encodeSound(8501, { loops: 3, delay: 55 });
    assert.deepEqual(ticksOf(f, wings), []);
    assert.deepEqual(ticksOf(f, blank), []);
    assert.deepEqual(ticksOf(f, encodeWidgetOpenSub(FADE, 174, 1,
      { postScripts: [{ scriptId: 948, args: [0, 255, 0, 0, 50] }] })), []);
    await pick(f);
    h.ticks(f, 8);
    assert.equal(s.getVarbit(9950), 2);
    assert.deepEqual(at(f), [1437, 3171]);
    assert.deepEqual(ticksOf(f, wings), [8]);
    assert.deepEqual(ticksOf(f, blank), [8, 13]);
  });
}

test("the approach to Renu cannot open a map after an interruption", async t => {
  for (const [name, interrupt] of Object.entries({ ...interruptions(), ...exits() })) {
    const f = await map(t, false, 5, true);
    await interrupt(f);
    h.ticks(f, 16);
    assert.notEqual(f.player.getInterfaceId(), 874, name);
    assert.equal(f.s.isSubInterfaceOpen(874), false, name);
  }
});

async function primio(t, distance) {
  const f = h.actor(t, { at: [3277, 3411 - distance, 0], done: ["children_of_the_sun"] });
  f.s = f.player.getPacketSender();
  for (const [name, value] of [["vmq2_first_travel", 4], ["varlamore_visited", 1]]) {
    f.s.sendVarbit(h.core.CacheDefinitions.getVarbitId(name), value);
  }
  const bird = h.spawn(f, 13371, [3277, 3411, 0]);
  bird.getMovementQueue().setBlockMovement(true);
  h.ticks(f, 2);
  assert.equal(bird.getCurrentDefinition(f.player).getActions()[0], "Travel");
  await send(f, { type: "npc_option", index: bird.getIndex(), clickType: 1 });
  return f;
}

test("interrupted approaches to Primio cannot start direct flights", async t => {
  for (const [name, interrupt] of Object.entries({ ...interruptions(), ...exits() })) {
    const f = await primio(t, 5);
    await interrupt(f);
    h.ticks(f, 16);
    assert.notDeepEqual(at(f), [1700, 3141], name);
    assert.equal(f.calls.some(call => call.name === "sendSoundEffect" && call.args[0] === 8501), false, name);
  }
});

test("Regulus cannot depart from a stale final line", async t => {
  for (const [name, interrupt] of Object.entries({ ...interruptions(), ...exits() })) {
    const f = h.actor(t, { at: [3281, 3412, 0], done: ["children_of_the_sun"] });
    f.s = f.player.getPacketSender();
    f.s.sendVarbit(h.core.CacheDefinitions.getVarbitId("vmq2_first_travel"), 4);
    f.s.sendVarbit(h.core.CacheDefinitions.getVarbitId("varlamore_visited"), 1);
    await h.talk(f, h.spawn(f, 13370, [3281, 3413, 0]));
    await h.continueLine(f);
    await h.choose(f, "Yes please.");
    await h.continueLine(f);
    assert.equal(h.shown(f)?.text, "Then we will depart at once.");
    await interrupt(f);
    await send(f, { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 });
    h.ticks(f, 16);
    assert.notDeepEqual(at(f), [1700, 3141], name);
    assert.equal(f.calls.some(call => call.name === "sendSoundEffect" && call.args[0] === 8501), false, name);
  }
});

for (let step = 0; step <= 6; step++) {
  test("flight interruption at +" + step + " never replays a timed step", async t => {
    for (const [name, interrupt] of Object.entries(exits())) {
      const f = await map(t);
      await pick(f);
      h.ticks(f, step);
      assert.deepEqual(at(f), step < 4 ? [1697, 3140] : [1437, 3171]);
      await interrupt(f);
      const mount = f.s.mountSubInterface(FADE, 174, 1);
      f.packets.length = 0;
      h.tick(f);
      assert.equal(f.s.getSubInterfaceAt(FADE), mount, name);
      h.ticks(f, 15);
      assert.deepEqual(ticksOf(f, blank), [], name);
      assert.equal(f.s.getVarbit(6719), 0, name);
      assert.equal(f.s.getVarbit(12393), 0, name);
      if (step < 4) assert.notDeepEqual(at(f), [1437, 3171], name);
      if (h.core.TeleportType[name]) assert.deepEqual(at(f), [3222, 3218], name);
      if (name === "shutdown") {
        assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
        h.PM.emitCustomEvent("quetzal:open", { player: f.player });
        assert.equal(f.player.getInterfaceId(), 874);
      }
    }
  });
}

test("new busy writers keep their value and harmless windows do not cancel landing", async t => {
  for (const owner of ["bank", "modal", "settings", "packed", "varbit"]) {
    const f = await map(t), { s, player } = f;
    await pick(f);
    h.ticks(f, 2);
    if (owner === "bank") player.getBank(0).open();
    if (owner === "modal") s.sendSubInterface(MAIN, 84, 0).setBusyModal(true);
    if (owner === "settings") h.PM.emitCustomEvent("settings:setting-clicked", { player, settingId: 389, handled: false });
    if (owner === "packed") s.sendConfig(3077, s.getVarp(3077));
    if (owner === "varbit") s.sendVarbit(12393, 1);
    f.packets.length = 0;
    h.ticks(f, 7);
    assert.deepEqual(at(f), [1437, 3171], owner);
    assert.equal(s.getVarbit(12393), 1, owner);
    assert.deepEqual(ticksOf(f, encodeVarbit(12393, 0)), [], owner);
    if (owner === "bank") assert.equal(player.getInterfaceId(), 12);
    if (owner === "modal") assert.ok(s.isSubInterfaceOpen(84));
    if (owner === "settings") {
      await send(f, { type: "dialogue_amount", amount: 37 });
      assert.equal(s.getVarbit(11031), 37);
    }
  }
});

const obstacle = require("../plugins/skills/agility/ObstacleRunner.Agility");
function petRenu(t) {
  const f = h.actor(t, { at: [1697, 3140, 0], done: ["children_of_the_sun", "twilights_promise"] });
  const { player } = f;
  h.PM.emitCustomEvent("quetzal:unlock", { player });
  const npc = h.spawn(f, 13355, [1696, 3141, 0]);
  npc.getMovementQueue().setBlockMovement(true);
  Renu.pet({ player, npc });
  f.s = player.getPacketSender();
  return f;
}

for (const busyVarbit of [true, false]) {
  test("Pet interrupted by an obstacle with busyVarbit " + busyVarbit, t => {
    const f = petRenu(t), { player, s } = f;
    h.tick(f);
    assert.equal(s.getVarbit(12393), 1);
    const writes = s.getBusyWrites();
    obstacle.run({ player }, [{ wait: 10 }], { busyVarbit });
    h.tick(f);
    assert.ok(player.getMovementQueue().isMovementBlocked());
    assert.equal(s.getBusyWrites(), writes + 1);
    assert.equal(s.getVarbit(12393), Number(busyVarbit));
    h.ticks(f, 11);
    assert.equal(s.getVarbit(12393), 0);
    assert.equal(player.getMovementQueue().isMovementBlocked(), false);
  });
}

test("Pet leaves a busy-only write before delayed acquisition untouched", t => {
  const f = petRenu(t), { s } = f;
  s.sendVarbit(12393, 1);
  const writes = s.getBusyWrites();
  h.ticks(f, 6);
  assert.equal(s.getBusyWrites(), writes);
  assert.equal(s.getVarbit(12393), 1);
});

test("Pet preserves a newer busy write before acquisition and at normal completion", t => {
  for (const early of [true, false]) {
    const f = petRenu(t), { player, s } = f;
    if (early) player.getMovementQueue().setBlockMovement(true);
    else h.tick(f);
    s.sendVarbit(12393, 1);
    const writes = s.getBusyWrites();
    h.ticks(f, 6);
    assert.equal(s.getBusyWrites(), writes);
    assert.equal(s.getVarbit(12393), 1);
  }
});

test("queued step survives a same-turn map pick", async t => {
  const f = await map(t), q = f.player.getMovementQueue();
  assert.equal(q.addFirstStep(new h.core.Location(1698, 3140, 0)), true);
  await pick(f);
  assert.equal(q.size(), 1);
  assert.equal(f.s.getSubInterfaceAt(MAIN), undefined);
  h.ticks(f, 8);
  assert.deepEqual(at(f), [1698, 3140]);
  assert.equal(f.s.getVarbit(9950), 0);
  assert.deepEqual(ticksOf(f, encodeSound(8501, { loops: 3, delay: 55 })), []);
  assert.deepEqual(ticksOf(f, blank), []);
  assert.deepEqual(ticksOf(f, encodeWidgetOpenSub(FADE, 174, 1,
    { postScripts: [{ scriptId: 948, args: [0, 255, 0, 0, 50] }] })), []);
});

for (const during of [true, false]) {
  test("map retires on obstacle " + (during ? "before a held click" : "without a click"), async t => {
    const f = await map(t), { player, s } = f;
    obstacle.run({ player }, [{ wait: 6 }], { busyVarbit: false });
    h.ticks(f, 3);
    if (during) {
      assert.equal(s.getSubInterfaceAt(MAIN), undefined);
      await pick(f);
    }
    assert.ok(player.getMovementQueue().isMovementBlocked());
    assert.equal(s.getVarbit(12393), 1);
    h.ticks(f, 8);
    assert.equal(player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(s.getVarbit(12393), 0);
    assert.equal(s.getSubInterfaceAt(MAIN), undefined);
    await pick(f);
    assert.equal(s.getVarbit(9950), 0);
    h.PM.emitCustomEvent("quetzal:open", { player });
    h.tick(f);
    await pick(f);
    h.ticks(f, 7);
    assert.deepEqual(at(f), [1437, 3171]);
  });
}

test("map rejects a hold released between ticks", async t => {
  const f = await map(t);
  f.player.getMovementQueue().setBlockMovement(true).setBlockMovement(false);
  await pick(f);
  assert.equal(f.s.getVarbit(9950), 0);
  assert.equal(f.s.getVarbit(12393), 0);
});

test("movement-only and busy obstacles keep their hold until completion, including ANCIENT arrival", async t => {
  for (const arrival of [false, true]) for (const busyVarbit of [false, true]) {
    const f = await map(t), { player, s } = f;
    await pick(f);
    h.tick(f);
    f.packets.length = 0;
    const start = () => obstacle.run({ player }, [{ wait: 10 }], { busyVarbit });
    if (arrival) h.core.TeleportHandler.teleport(player, away(), h.core.TeleportType.ANCIENT, false, start);
    else start();
    h.ticks(f, 8);
    assert.ok(obstacle.isBusy(player));
    assert.ok(player.getMovementQueue().isMovementBlocked());
    assert.equal(s.getVarbit(12393), 1);
    assert.deepEqual(ticksOf(f, encodeVarbit(12393, 0)), []);
    h.ticks(f, 12);
    assert.equal(player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(s.getVarbit(12393), 0);
    assert.equal(ticksOf(f, encodeVarbit(12393, 0)).length, 1);
  }
});

test("minimap write count includes repeated hides and whole varps", async t => {
  const { s } = await map(t);
  const base = h.core.CacheDefinitions.getVarbit(6719).baseVar;
  const before = s.getMinimapStateWrites();
  s.sendVarbit(6719, 2).sendVarbit(6719, 2);
  assert.equal(s.getMinimapStateWrites(), before + 2);
  s.sendConfig(base, s.getVarp(base));
  s.sendVarbit(12393, 1).sendConfig(3077, s.getVarp(3077));
  assert.equal(s.getMinimapStateWrites(), before + 3);
});

for (const step of [1, 3, 4]) {
  test("Darkness keeps its minimap hide after flight interruption at +" + step, async t => {
    const Darkness = require("../plugins/world/Darkness.plugin");
    const f = await map(t), { player, s } = f;
    await pick(f);
    h.ticks(f, step);
    assert.equal(s.getVarbit(6719), 2);
    player.moveTo(new h.core.Location(1750, 5200, 0));
    Darkness.processDarknessAt(player);
    assert.equal(s.getVarbit(278), 3);
    h.ticks(f, 2);
    Darkness.processDarknessAt(player);
    assert.equal(s.getSubInterfaceAt(FADE)?.groupId, 96);
    assert.equal(s.getVarbit(278), 3);
    assert.equal(s.getVarbit(6719), 2);
    assert.deepEqual(ticksOf(f, encodeVarbit(6719, 0)), []);
  });
}

test("packed minimap hide survives normal flight cleanup", async t => {
  const f = await map(t), { s } = f;
  await pick(f);
  h.tick(f);
  const base = h.core.CacheDefinitions.getVarbit(6719).baseVar;
  s.sendConfig(base, s.getVarp(base));
  h.ticks(f, 7);
  assert.deepEqual(at(f), [1437, 3171]);
  assert.equal(s.getVarbit(6719), 2);
});

test("minimap restoration respects earlier and later states", async t => {
  for (const previous of [true, false]) {
    const f = await map(t);
    if (previous) f.s.sendVarbit(6719, 5);
    await pick(f);
    h.tick(f);
    assert.equal(f.s.getVarbit(6719), previous ? 5 : 2);
    if (!previous) f.s.sendVarbit(6719, 3);
    h.ticks(f, 7);
    assert.equal(f.s.getVarbit(6719), previous ? 5 : 3);
  }
});

test("direct Primio trip takes busy at +1, lands at +4 and releases at +5", async t => {
  const f = await primio(t, 1);
  for (let i = 0; i < 5 && !f.s.getSubInterfaceAt(FADE); i++) h.tick(f);
  assert.equal(f.s.getSubInterfaceAt(FADE)?.groupId, 174);
  const departure = at(f);
  for (let step = 0; step <= 5; step++) {
    const held = step > 0 && step < 5;
    assert.equal(f.s.getVarbit(12393), Number(held), "busy at +" + step);
    assert.equal(f.s.getVarbit(6719), held ? 2 : 0);
    assert.deepEqual(at(f), step < 4 ? departure : [1700, 3141]);
    h.tick(f);
  }
});

const { Common, Whistle, Sites, Renu } = require("../plugins/world/Quetzals.plugin")._test;
const whistlePick = () => widget(949, 12, 1);
async function signal(t, depart = true) {
  const id = Common.obj("hg_quetzalwhistle_basic");
  const f = h.actor(t, { at: [1697, 3140, 0], items: [id] });
  f.s = f.player.getPacketSender();
  f.whistle = Whistle.whistleOf(id);
  f.charges = () => Whistle.chargesOf(f.player, f.whistle);
  Whistle.setCharges(f.player, f.whistle, 4);
  f.s.sendVarbit(Common.varbitId("settings_quetzalwhistle_default_tp"), 0);
  f.signal = () => send(f, { type: "inventory_action", itemId: id, slot: 0, widgetId: 3214, option: "Signal" });
  h.ticks(f, 2);
  await f.signal();
  h.tick(f);
  assert.equal(f.player.getInterfaceId(), 949);
  if (depart) {
    await send(f, whistlePick());
    assert.equal(f.animations.at(-1)?.id, h.core.CacheDefinitions.getSeqId("human_quetzal_whistle"));
  }
  return f;
}

test("whistle consumes exactly one charge on +8 and keeps newer display writes", async t => {
  for (const packed of [true, false]) {
    const f = await signal(t), { player, s } = f;
    h.ticks(f, 7);
    assert.equal(f.charges(), 4);
    assert.equal(s.getVarbit(6719), 2);
    assert.equal(s.getSubInterfaceAt(FADE)?.groupId, 174);
    const mount = s.mountSubInterface(FADE, 174, 1);
    h.PM.emitCustomEvent("boss-hud:show", { player, npcId: 123, current: 88, maximum: 99 });
    if (packed) {
      const base = h.core.CacheDefinitions.getVarbit(6719).baseVar;
      s.sendConfig(base, s.getVarp(base));
      s.sendConfig(3077, s.getVarp(3077));
    } else s.sendVarbit(6719, 2).sendVarbit(12393, 1);
    h.tick(f);
    assert.equal(f.charges(), 3);
    assert.deepEqual(at(f), [1437, 3171]);
    h.ticks(f, 5);
    assert.equal(s.getVarbit(9950), 2);
    assert.equal(s.getVarbit(6719), 2);
    assert.equal(s.getVarbit(12393), 1);
    assert.equal(s.getSubInterfaceAt(FADE), mount);
    assert.equal(s.getVarbit(6099), 88);
  }
});

test("whistle queued picks and equal replacements cannot borrow a new map or item", async t => {
  const f = await signal(t, false);
  await f.connection.dispatch([whistlePick()]);
  Whistle.signal({ player: f.player, itemId: f.whistle.id, slot: 0 });
  const mount = f.s.getSubInterfaceAt(MAIN);
  f.connection.processTurnPackets();
  assert.equal(f.s.getSubInterfaceAt(MAIN), mount);
  await send(f, widget(161, 62, 0));
  h.tick(f);
  assert.equal(f.s.getSubInterfaceAt(MAIN), mount);
  await send(f, whistlePick());
  h.ticks(f, 7);
  assert.equal(f.s.getVarbit(6719), 2);
  f.player.getInventory().setItem(0, new h.core.Item(f.whistle.id, 1));
  h.ticks(f, 6);
  assert.equal(f.charges(), 4);
  assert.equal(f.s.getVarbit(6719), 0);
  assert.equal(f.s.getSubInterfaceAt(FADE), undefined);
  assert.deepEqual(at(f), [1697, 3140]);
});

function materialsForBuild(t, at) {
  const f = h.actor(t, { at, stage: h.quest().completionValue });
  f.s = f.player.getPacketSender();
  const inv = f.player.getInventory();
  for (const [name, n] of Object.entries(Common.data.landingSite.materials)) inv.add(new h.core.Item(Common.obj(name), n), false);
  return f;
}

function builder(t) {
  const f = materialsForBuild(t, [1697, 3140, 0]);
  const objectId = h.core.CacheDefinitions.getLocId("quetzal_landing_site_camtorum");
  Sites.build({ player: f.player, objectId });
  assert.ok(f.player.getMovementQueue().isMovementBlocked());
  f.complete = () => Common.siteBuilt(f.player, Common.siteById(5));
  return f;
}

test("Build requires the original materials for all six ticks", t => {
  for (const replace of [false, true]) {
    const f = builder(t), inv = f.player.getInventory();
    h.ticks(f, 5);
    assert.equal(f.complete(), false);
    const clay = Common.obj("softclay");
    if (replace) inv.setItem(inv.getSlotForItemId(clay), new h.core.Item(clay, 1));
    h.tick(f);
    assert.equal(f.complete(), !replace);
    assert.equal(inv.getAmount(clay), replace ? 4 : 0);
    assert.equal(inv.getAmount(Common.obj("hg_seedsack")), replace ? 10 : 0);
  }
});

test("leaving the world before the spend tick keeps charges and materials", async t => {
  for (const build of [true, false]) {
    const f = build ? builder(t) : await signal(t);
    h.ticks(f, build ? 5 : 7);
    f.player.requestLogout();
    assert.equal(f.player.isLeavingWorld(), true);
    h.core.World.process();
    assert.equal(f.player.isRegistered(), false);
    if (build) assert.equal(f.player.getInventory().getAmount(Common.obj("softclay")), 4);
    else assert.equal(f.charges(), 4);
  }
});

test("whistle and Build stop on death, shutdown, teleports, forced moves and new holds", async t => {
  const cases = { ...exits() };
  for (const busyVarbit of [false, true]) cases["hold " + busyVarbit] = ({ player }) =>
    obstacle.run({ player }, [{ wait: 10 }], { busyVarbit });
  cases.cancelled = ({ player }) => {
    const task = new h.core.ForceMovementTask(player, 5,
      new h.core.ForceMovement(player.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 150, 1, 819));
    h.core.TaskManager.submit(task);
    task.stop();
  };
  for (const build of [true, false]) for (const [name, interrupt] of Object.entries(cases)) {
    const f = build ? builder(t) : await signal(t);
    h.ticks(f, build ? 5 : 7);
    await interrupt(f);
    h.tick(f);
    if (name.startsWith("hold")) assert.ok(f.player.getMovementQueue().isMovementBlocked(), name);
    h.ticks(f, 15);
    if (build) assert.equal(f.complete(), false, name);
    else {
      assert.equal(f.charges(), 4, name);
      assert.equal(f.s.getVarbit(6719), 0, name);
      assert.equal(f.s.getVarbit(12393), 0, name);
      assert.equal(f.s.getSubInterfaceAt(FADE), undefined, name);
    }
  }
});

test("whistle maps preserve covering interfaces and instant answers", async t => {
  const covers = { ...interruptions(),
    equipment: async f => {
      await send(f, widget(387, 1));
      return () => f.s.isSubInterfaceOpen(84);
    },
    trade: f => { f.s.sendSubInterface(MAIN, 335, 0); return () => f.s.isSubInterfaceOpen(335); },
  };
  for (const [name, cover] of Object.entries(covers)) {
    const f = await signal(t, false);
    const kept = await cover(f);
    await send(f, whistlePick());
    h.ticks(f, 12);
    if (typeof kept === "function") assert.ok(kept(), name);
    assert.equal(f.charges(), 4, name);
    assert.notEqual(f.player.getInterfaceId(), 949, name);
  }
});

test("decimal counters survive a PlayerSave round trip and count toward an imbue", t => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { Imbue } = require("../plugins/world/Quetzals.plugin")._test;
  const { player } = h.actor(t, { at: [1697, 3140, 0] });
  player.setAttribute(Whistle.CHARGES_ATTRIBUTE, { basic: "05", enhanced: "20", perfected: "50" });
  player.setAttribute(Imbue.FED_ATTRIBUTE, "9999");
  const save = PlayerSave.fromPlayer(player);
  save.attributes = JSON.parse(JSON.stringify(save.attributes));
  const restored = h.actor(t, { at: [1697, 3140, 0] }).player;
  save.applyToPlayer(restored);
  for (const tier of Whistle.whistles().filter(w => w.charges != null)) {
    assert.equal(Whistle.chargesOf(restored, tier), tier.charges);
  }
  Imbue.countCharging(restored, 1);
  assert.equal(restored.getAttribute(Imbue.FED_ATTRIBUTE), 10000);
});

test("updating enhanced charges preserves decimal progress on other tiers as numbers", t => {
  const { player } = h.actor(t, { at: [1697, 3140, 0] });
  player.setAttribute(Whistle.CHARGES_ATTRIBUTE, { basic: "4", enhanced: 12, perfected: "49" });
  Whistle.setCharges(player, Whistle.whistles().find(w => w.tier === "enhanced"), 13);
  assert.deepEqual(player.getAttribute(Whistle.CHARGES_ATTRIBUTE), { basic: 4, enhanced: 13, perfected: 49 });
});

test("malformed saved charges and destinations cannot grant travel or write unrelated varps", t => {
  const { player } = h.actor(t, { at: [1697, 3140, 0] });
  for (const whistle of Whistle.whistles().filter(w => w.charges !== null)) {
    for (const bad of [-1, 1.5, " 4", "+4", "4.0", "4e0", "0x4", true, whistle.charges + 1, String(whistle.charges + 1), [4], {}, null]) {
      player.setAttribute(Whistle.CHARGES_ATTRIBUTE, { [whistle.tier]: bad });
      assert.equal(Whistle.chargesOf(player, whistle), 0);
    }
  }
  const { Imbue } = require("../plugins/world/Quetzals.plugin")._test;
  const id = Common.obj("hg_quetzalwhistle_perfected");
  player.getInventory().add(new h.core.Item(id, 1), false);
  for (const bad of ["10001", "1e4", "10000 ", [10000], true, {}, 10001]) {
    player.setAttribute(Imbue.FED_ATTRIBUTE, bad);
    Imbue.upgrade(player);
    assert.ok(player.getInventory().contains(id));
  }
  player.setAttribute(Imbue.FED_ATTRIBUTE, "10000");
  Imbue.upgrade(player);
  assert.ok(!player.getInventory().contains(id));
  const s = player.getPacketSender(), { baseVar, startBit } = h.core.CacheDefinitions.getVarbit(9950);
  s.sendVarbit(9950, 15);
  player.setAttribute(Common.VARPS_ATTRIBUTE, { [baseVar]: 15 << startBit, 3077: -1 });
  Common.restore({ player });
  assert.equal(s.getVarbit(9950), 0);
  assert.equal(s.getVarbit(12393), 0);
});

test("Last-destination flies to the Hunter Guild without rewriting the destination", async t => {
  const f = await map(t);
  await send(f, { type: "interface_close" });
  f.s.sendVarbit(9950, 4);
  f.packets.length = 0;
  const bird = f.npcs[0];
  const clickType = bird.getCurrentDefinition(f.player).getActions().indexOf("Last-destination") + 1;
  assert.equal(clickType, 3);
  f.start = f.tick;
  await send(f, { type: "npc_option", index: bird.getIndex(), clickType });
  for (let i = 0; i < 4 && !f.s.getSubInterfaceAt(FADE); i++) h.tick(f);
  f.start = f.tick;
  assert.deepEqual(ticksOf(f, encodeSound(8501, { loops: 3, delay: 55 })), [0]);
  h.tick(f);
  assert.equal(f.s.getVarbit(12393), 1);
  assert.equal(f.s.getVarbit(6719), 2);
  h.ticks(f, 3);
  assert.deepEqual(at(f), [1585, 3053]);
  h.tick(f);
  assert.equal(f.s.getVarbit(12393), 0);
  assert.equal(f.s.getVarbit(6719), 0);
  assert.deepEqual(ticksOf(f, blank), [0, 5]);
  h.ticks(f, 2);
  assert.equal(f.s.getSubInterfaceAt(FADE), undefined);
  assert.deepEqual(ticksOf(f, encodeVarbit(9950, 4)), []);
  assert.equal(f.calls.filter(c => c.name === "sendVarbit" && c.args[0] === 9950).length, 1);
});

const CHAT = (162 << 16) | 568;
async function question(t, group, beforeTalk) {
  const f = h.actor(t, { at: [3281, 3412, 0], items: [995], done: ["children_of_the_sun"] });
  f.s = f.player.getPacketSender();
  f.s.sendVarbit(Common.varbitId("vmq2_first_travel"), 4);
  f.s.sendVarbit(Common.varbitId("varlamore_visited"), 1);
  if (group === 229) {
    Sites.build({ player: f.player, objectId: h.core.CacheDefinitions.getLocId("quetzal_landing_site_camtorum") });
  } else {
    beforeTalk?.(f);
    await h.talk(f, h.spawn(f, 13370, [3281, 3413, 0]));
    if (group !== 231) await h.continueLine(f);
    if (group === 217) await h.choose(f, "Yes please.");
  }
  assert.equal(f.s.getSubInterfaceAt(CHAT)?.groupId, group);
  f.reply = () => ({ type: "dialogue_continue", widgetId: (group << 16) | (group === 219 ? 1 : group === 229 ? 4 : 5),
    childIndex: group === 219 ? 1 : -1 });
  return f;
}

for (const native of [true, false]) {
  function present(player, answer) {
    if (native) {
      const entry = new h.core.OptionDialogue(0, { executeOption() { answer(); } }, "Yes", "No");
      player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(entry).add(new h.core.EndDialogue(1)), {});
    } else {
      h.core.MultiChatboxPrompt.showPrompt("test", player, "Replacement", ["Yes", () => answer()]);
    }
  }

  test("group 219 lets Regulus replace a " + (native ? "native option" : "shared prompt"), async t => {
    let clickedMount;
    const f = await question(t, 219, ({ player, s }) => {
      present(player, () => assert.fail("stale selection"));
      clickedMount = s.getSubInterfaceAt(CHAT);
      player.getDialogueManager().reset();
      s.sendInterfaceRemoval();
    });
    const { player, s } = f, mount = s.getSubInterfaceAt(CHAT);
    assert.equal(clickedMount.groupId, 219);
    const input = { player, packet: f.reply(), clickedMount, handled: false };
    h.PM.emitCustomEvent("player:input", input);
    assert.equal(input.handled, false);
    assert.equal(h.PM.emitInterfaceActionClick({ player, buttonId: input.packet.widgetId,
      groupId: 219, action: 1, clickedMount, handled: false }), true);
    assert.equal(s.getSubInterfaceAt(CHAT), mount);
    await h.choose(f, "Yes please.");
    assert.equal(s.getSubInterfaceAt(CHAT)?.groupId, 217);
  });

  test("group 219 leaves Regulus replies to dispatch before a fresh " + (native ? "OptionDialogue" : "MultiChatboxPrompt"), async t => {
    const f = await question(t, 219), { player, connection, s } = f;
    const clickedMount = s.getSubInterfaceAt(CHAT);
    await connection.dispatch([f.reply()]);
    player.getDialogueManager().reset();
    let answers = 0;
    present(player, () => answers++);
    const mount = s.getSubInterfaceAt(CHAT);
    for (const packet of [f.reply(), widget(219, 1, 1)]) {
      const input = { player, packet, clickedMount, handled: false };
      h.PM.emitCustomEvent("player:input", input);
      assert.equal(input.handled, false);
    }
    connection.processTurnPackets();
    assert.equal(answers, 0);
    assert.equal(s.getSubInterfaceAt(CHAT), mount);
    await send(f, f.reply());
    assert.equal(answers, 1);
  });
}

for (const [group, action] of [[219, false], [219, true], [229], [231], [217]]) {
  test("retired Quetzal replies leave a fresh native dialogue usable in group " + group + (action ? " via widget_action" : ""), async t => {
    const f = await question(t, group);
    if (action) f.reply = () => widget(219, 1, 1);
    const { player, connection, s } = f;
    await connection.dispatch([f.reply()]);
    let answers = 0;
    const entry = group === 219 ? new h.core.OptionDialogue(0, { executeOption() { answers++; } }, "Yes", "No")
      : group === 229 ? new h.core.StatementDialogue(0, "New message")
      : group === 231 ? new h.core.NpcDialogue(0, 12884, "New question")
      : new h.core.PlayerDialogue(0, "New answer");
    const chain = new h.core.DialogueChainBuilder().add(entry).add(new h.core.EndDialogue(1));
    player.getDialogueManager().startDialogues(chain, {});
    const mount = s.getSubInterfaceAt(CHAT);
    connection.processTurnPackets();
    h.tick(f);
    assert.equal(answers, 0);
    assert.equal(s.getSubInterfaceAt(CHAT), mount);
    assert.equal(player.getDialogueManager().getCurrent(), entry);
    await send(f, f.reply());
    if (group === 219) assert.equal(answers, 1);
    else assert.notEqual(player.getDialogueManager().getCurrent(), entry);
  });
}

test("Regulus replies respect prompts and covering windows but keep occupied Inventory usable", async t => {
  const { bank, creation, modal, ...rest } = interruptions();
  for (const [name, cover] of Object.entries({ bank, creation, modal, ...rest, shutdown: stopCalledOff })) {
    const f = await question(t, 219);
    await send(f, widget(161, 62, 0));
    h.tick(f);
    assert.equal(f.s.getSubInterfaceAt(CHAT)?.groupId, 219);
    const kept = await cover(f);
    await send(f, f.reply());
    h.tick(f);
    if (typeof kept === "function") assert.ok(kept(), name);
    assert.notEqual(f.s.getSubInterfaceAt(CHAT)?.groupId, 217, name);
    assert.notEqual(f.s.getSubInterfaceAt(CHAT)?.groupId, 219, name);
  }
});

async function firstTrip(t) {
  const f = h.actor(t, { at: [3281, 3412, 0], done: ["children_of_the_sun"] });
  f.s = f.player.getPacketSender();
  f.s.sendVarbit(9652, 2).sendVarbit(9650, 0);
  await h.talk(f, h.spawn(f, 13370, [3281, 3413, 0]));
  for (let i = 0; i < 10 && !f.s.getSubInterfaceAt(FADE); i++) {
    if (h.shown(f)?.who === "menu") await h.choose(f, "Let's do it!");
    else await h.continueLine(f);
  }
  assert.equal(f.s.getSubInterfaceAt(FADE)?.groupId, 174);
  f.start = f.tick;
  return f;
}

test("first flight sounds at +2, lands at +6 and welcomes at +9", async t => {
  const f = await firstTrip(t);
  h.ticks(f, 5);
  assert.deepEqual(at(f), [3281, 3412]);
  assert.deepEqual(f.calls.filter(c => c.name === "sendSoundEffect" && c.args[0] === 8501)
    .map(c => [c.tick - f.start, ...c.args.slice(1, 3)]), [[2, 3, 25]]);
  assert.equal(f.s.getVarbit(6719), 2);
  h.tick(f);
  assert.deepEqual(at(f), [1700, 3141]);
  assert.equal(f.s.getVarbit(9650), 0);
  h.tick(f);
  assert.equal(f.s.getVarbit(9650), 1);
  assert.equal(f.s.getVarbit(9652), 3);
  assert.equal(f.s.getVarbit(6719), 0);
  h.tick(f);
  assert.equal(h.shown(f), null);
  h.tick(f);
  assert.equal(h.shown(f)?.text, "Well, here we are! Welcome to Fortis!");
  assert.equal(f.s.getSubInterfaceAt(FADE)?.groupId, 174);
  await send(f, { type: "move", worldX: 1699, worldY: 3141, modifierFlags: 0 });
  assert.equal(f.s.getSubInterfaceAt(FADE), undefined);
});

test("first flight cannot replace a new window with the delayed welcome", async t => {
  for (const step of [5, 6, 7, 8]) {
    const f = await firstTrip(t);
    h.ticks(f, step);
    const mount = f.s.mountSubInterface(MAIN, 84, 0);
    h.ticks(f, 10);
    assert.equal(f.s.getSubInterfaceAt(MAIN), mount);
    assert.equal(h.shown(f), null);
    assert.equal(f.s.getVarbit(9652), 3);
    assert.equal(f.s.getSubInterfaceAt(FADE), undefined);
  }
});

test("first flight retains a landed visit through logout but never welcomes after leaving", async t => {
  for (const step of [5, 6, 8]) {
    const f = await firstTrip(t);
    h.ticks(f, step);
    f.player.requestLogout();
    h.core.World.process();
    assert.equal(f.player.isRegistered(), false);
    assert.equal(f.s.getVarbit(9650), Number(step >= 6));
    assert.equal(h.shown(f), null);
  }
});

test("Build at the actual Cam Torum site consumes the materials once", async t => {
  const { CacheDefinitions, RegionManager } = h.core;
  const npc = [...CacheDefinitions.getNpcNames()].find(([, name]) => name === "quetzal_camtorum")[0];
  const { x, y, level } = require("../data/definitions/npc-spawns.json").find(row => row.id === npc);
  RegionManager.loadMapFiles(x, y);
  const f = materialsForBuild(t, [x + 1, y - 1, level]);
  const id = CacheDefinitions.getLocId("quetzal_landing_site_camtorum");
  h.ticks(f, 2);
  const click = { type: "object_option", id, x, y, clickType: 1 };
  await f.connection.dispatch([click, { ...click }]);
  for (let i = 0; i < 10 && !f.player.getMovementQueue().isMovementBlocked(); i++) h.tick(f);
  assert.ok(f.player.getMovementQueue().isMovementBlocked());
  h.ticks(f, 5);
  assert.equal(f.player.getInventory().getAmount(Common.obj("softclay")), 4);
  h.tick(f);
  assert.equal(f.player.getInventory().getAmount(Common.obj("softclay")), 0);
  assert.equal(Common.siteBuilt(f.player, Common.siteById(5)), true);
  assert.equal(h.shown(f)?.text, "You build a quetzal landing site.");
});
