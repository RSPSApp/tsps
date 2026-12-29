const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeWidgetRunScript, encodeWidgetSetHidden, encodeWidgetSetText, encodeWidgetOpenSub,
  encodeVarbit, encodeVarp } = require("../dist/net/protocol/ClientProtocol");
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
