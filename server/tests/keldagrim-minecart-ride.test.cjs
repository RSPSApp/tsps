const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const protocol = require("../dist/net/protocol/ClientProtocol");
const ride = require("../plugins/world/keldagrimminecarts/Ride.KeldagrimMinecarts");
const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
const FADE = (161 << 16) | 1, BUSY = 12393, MAP = 6719;
const trapdoor = { type: "object_option", id: 16168, x: 3140, y: 3504, clickType: 2 };
const start = [3141, 3504, 0];
const away = () => new h.core.Location(3222, 3218, 0);
const overlay = p => p.getPacketSender().getSubInterfaceAt(FADE);

before(async () => {
  h.key = "giant_dwarf";
  h.tick = h.worldTick;
  await h.setup([[3141, 3504], [2919, 10164], [2995, 9835], [2876, 9869]], { definitions: true });
});
after(() => h.teardown());

function passenger(t, at = start) {
  const f = h.actor(t, { at, stage: h.quest().completionValue, done: ["fishing_contest"] });
  f.player.getInventory().adds(995, 500);
  h.ticks(f, 3);
  f.player.getPacketSender().sendInterfaceRemoval();
  const session = f.player.getSession(), send = session.sendClientPacket;
  f.frames = [];
  t.mock.method(session, "sendClientPacket", function(frame) {
    f.frames.push(Buffer.from(frame));
    return send.call(this, frame);
  });
  return f;
}

async function board(f, packet = trapdoor) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
  for (let i = 0; i < 8 && !ride.riding(f.player); i++) h.tick(f);
  assert.ok(ride.riding(f.player));
}

const sound = (id, delay = 0) => protocol.encodeSound(id, { loops: 1, delay });
const roll = sound(1602, 30), turn = sound(1113), move = sound(1112);
const fade = out => [
  protocol.encodeWidgetSetText((174 << 16) | 4, ""),
  protocol.encodeWidgetOpenSub(FADE, 174, 1, { postScripts: [{ scriptId: 948, args: out ? [0, 255, 0, 0, 50] : [0, 0, 0, 255, 50] }] }),
  protocol.encodeWidgetSetHidden((303 << 16) | 5, true),
  protocol.encodeWidgetRunScript(2249, [(303 << 16) | 1]),
];
const busy = n => protocol.encodeVarbit(BUSY, n), map = n => protocol.encodeVarbit(MAP, n);
const close = protocol.encodeWidgetCloseSub(FADE);
const relevant = [roll, turn, move, ...fade(true), ...fade(false), busy(1), busy(0), map(2), map(0), close];

function packets(f, expected, last) {
  for (let tick = 0; tick <= last; tick++) {
    if (tick) h.tick(f);
    assert.deepEqual(f.frames.filter(frame => relevant.some(packet => packet.equals(frame))), expected[tick] ?? [], "tick +" + tick);
    f.frames.length = 0;
  }
}

test("arrival plays both bends, restores the screen and stays busy through dismount", async t => {
  const f = passenger(t);
  await board(f);
  packets(f, { 0: [busy(1), ...fade(true)], 5: [roll, ...fade(false), turn], 6: [turn, turn], 7: [turn], 22: [busy(0), close] }, 23);
  assert.ok(f.player.getLocation().equals(new h.core.Location(2909, 10174, 0)));
});

test("Grand Exchange departure sounds follow the two turns and fade", async t => {
  const f = passenger(t, [2923, 10172, 0]);
  await board(f, { type: "object_option", id: 7028, x: 2923, y: 10171, clickType: 1 });
  packets(f, { 0: [busy(1)], 1: [roll], 8: [turn], 9: [turn], 10: [turn], 11: [turn],
    13: [move, ...fade(true)], 19: fade(false), 22: [busy(0), close] }, 23);
  assert.ok(f.player.getLocation().equals(new h.core.Location(...start)));
});

for (const replacement of [false, true]) test("closed tunnel minimap, later writer=" + replacement, async t => {
  const f = passenger(t, [2919, 10165, 0]), p = f.player, out = p.getPacketSender();
  p.setAttribute("quest.forgettable_tale.boarding", true);
  h.quest("forgettable_tale").setStage(p, 10);
  await board(f, { type: "object_option", id: 7028, x: 2919, y: 10164, clickType: 1 });
  packets(f, { 0: [busy(1)], 1: [roll], 4: [turn], 6: [turn], 8: fade(true), 15: [map(2)] }, 15);
  if (replacement) out.sendVarbit(MAP, 2);
  f.frames.length = 0;
  h.ticks(f, 12);
  assert.equal(out.getVarbit(MAP), replacement ? 2 : 0);
  assert.equal(f.frames.filter(frame => frame.equals(map(0))).length, Number(!replacement));
  h.ticks(f, 3);
  assert.equal(out.getVarbit(MAP), replacement ? 2 : 0);
});

for (const kind of ["ANCIENT", "LUNAR", "ARCEUUS", "LEVER", "LADDER_UP", "PURO_PURO"]) {
  test("a Keldagrim glide yields to " + kind + " and the next movement-only obstacle", async t => {
    const f = passenger(t), p = f.player, out = p.getPacketSender();
    await board(f);
    h.ticks(f, 7);
    assert.ok(p.getForceMovement());
    h.core.TeleportHandler.teleport(p, away(), h.core.TeleportType[kind], false,
      () => runner.run({ player: p }, [{ wait: 12 }], { busyVarbit: false }));
    h.tick(f);
    assert.equal(ride.riding(p), false);
    assert.equal(overlay(p), undefined);
    for (let tick = 0; tick < 12 && !runner.isBusy(p); tick++) h.tick(f);
    assert.ok(runner.isBusy(p));
    assert.ok(p.getMovementQueue().isMovementBlocked());
    assert.equal(out.getVarbit(BUSY), 1);
    h.ticks(f, 18);
    assert.ok(p.getLocation().equals(away()));
    assert.equal(p.getMovementQueue().isMovementBlocked(), false);
    assert.equal(out.getVarbit(BUSY), 0);
  });
}

test("a later fade, busy write and movement hold survive cart cleanup", async t => {
  const f = passenger(t), p = f.player, out = p.getPacketSender(), queue = p.getMovementQueue();
  await board(f);
  h.ticks(f, 2);
  const replacement = out.mountSubInterface(FADE, 174, 1);
  out.sendVarbit(BUSY, 1);
  queue.setBlockMovement(true);
  h.ticks(f, 24);
  assert.equal(overlay(p), replacement);
  assert.ok(queue.isMovementBlocked());
  assert.equal(out.getVarbit(BUSY), 1);
  assert.equal(ride.riding(p), false);
});

test("a paid rider lands before the owned fade closes on World removal", async t => {
  const f = passenger(t, [2923, 10176, 0]), p = f.player, out = p.getPacketSender();
  p.getInventory().adds(5020, 1);
  await board(f, { type: "object_option", id: 7028, x: 2923, y: 10175, clickType: 1 });
  h.ticks(f, 12);
  const mount = overlay(p), closed = [], closeMount = out.closeSubInterfaceMount;
  assert.equal(mount?.groupId, 174);
  t.mock.method(out, "closeSubInterfaceMount", function(layer) {
    if (layer === mount) closed.push(p.getLocation().clone());
    return closeMount.call(this, layer);
  });
  const logout = p.onLogout, registered = [];
  t.mock.method(p, "onLogout", function() {
    registered.push(this.isRegistered());
    return logout.call(this);
  });
  p.requestLogout();
  h.core.World.process();
  assert.deepEqual(registered, [false]);
  assert.ok(p.getLocation().equals(new h.core.Location(2995, 9835, 0)));
  assert.equal(closed.length, 1);
  assert.ok(closed[0].equals(p.getLocation()));
  assert.equal(p.getInventory().getAmount(5020), 0);
  assert.equal(ride.riding(p), false);
});

async function inspect(f) {
  await f.connection.dispatch([{ ...trapdoor, clickType: 1 }]);
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  assert.match(h.shown(f)?.text ?? "", /Ahoy up there/);
  await h.continueLine(f);
  await h.choose(f, "Yes please.");
  assert.equal(h.shown(f)?.text, "Yes please.");
}

test("Inspect waits for the player's Continue even after a long read and occupied Inventory", async t => {
  const f = passenger(t, [3143, 3504, 0]);
  await inspect(f);
  assert.equal(f.player.getInventory().get(0).getId(), 995);
  await f.connection.dispatch([{ type: "widget_action", groupId: 161, childId: 62, widgetId: (161 << 16) | 62, buttonNum: 1 }]);
  h.ticks(f, 15);
  assert.equal(h.shown(f)?.text, "Yes please.");
  assert.ok(!ride.riding(f.player));
  assert.equal(f.player.getPacketSender().getVarbit(BUSY), 1);
  f.frames.length = 0;
  await h.continueLine(f);
  assert.ok(ride.riding(f.player));
  packets(f, { 0: fade(true), 6: [roll, ...fade(false), turn], 7: [turn, turn], 8: [turn], 23: [busy(0), close] }, 23);
  assert.ok(f.player.getLocation().equals(new h.core.Location(2909, 10174, 0)));
});

for (const reason of ["Escape", "interface", "replacement", "shutdown", "same tile", "queued step", "hold"]) {
  test("Inspect never takes a closed Yes line for Continue after " + reason, async t => {
    const f = passenger(t), p = f.player, out = p.getPacketSender(), queue = p.getMovementQueue();
    await inspect(f);
    const reply = { type: "dialogue_continue", widgetId: (217 << 16) | 5, childIndex: -1 };
    if (reason === "Escape") await f.connection.dispatch([{ type: "interface_close" }]);
    if (reason === "interface") p.interactionCleared("interface");
    if (reason === "replacement") { p.setInterfaceId(94); p.setInterfaceId(-1); }
    if (reason === "shutdown") h.PM.emitServerShutdown({ timestamp: Date.now() });
    if (reason === "same tile") p.moveTo(p.getLocation().clone());
    if (reason === "hold") { queue.setBlockMovement(true); queue.setBlockMovement(false); }
    if (reason === "queued step") queue.addFirstStep(new h.core.Location(3142, 3504, 0));
    await f.connection.dispatch([reply]);
    f.connection.processTurnPackets();
    if (reason === "queued step") assert.equal(queue.size(), 1);
    h.ticks(f, 4);
    assert.ok(!ride.riding(p));
    assert.equal(overlay(p), undefined);
    assert.equal(out.getVarbit(BUSY), 0);
  });
}

for (const amount of [true, false]) for (const held of [true, false]) {
  test("Inspect yields to " + (held ? "held " : "instant ") + (amount ? "amount" : "text"), async t => {
    const f = passenger(t), p = f.player, out = p.getPacketSender(), answers = [];
    await inspect(f);
    const action = { execute(...args) { answers.push(args); } };
    if (amount) { p.setEnteredAmountAction(action); out.sendEnterAmountPrompt("How many?"); }
    else { p.setEnteredSyntaxAction(action); out.sendEnterInputPrompt("Name?"); }
    if (held) h.tick(f);
    const answer = amount ? { type: "dialogue_amount", amount: 4 } : { type: "dialogue_input", value: "test" };
    await f.connection.dispatch([answer, { type: "dialogue_continue", widgetId: (217 << 16) | 5, childIndex: -1 }]);
    h.ticks(f, 3);
    assert.equal(answers.length, 1);
    assert.ok(answers[0].includes(amount ? 4 : "test"));
    assert.ok(!ride.riding(p));
    await inspect(f);
    await h.continueLine(f);
    assert.ok(ride.riding(p));
  });
}

test("White Wolf departure turns at +9 and +10 and fades once at +16", async t => {
  const f = passenger(t, [2919, 10170, 0]);
  f.player.getInventory().adds(5022, 1);
  await board(f, { type: "object_option", id: 7028, x: 2919, y: 10169, clickType: 1 });
  packets(f, { 0: [busy(1)], 1: [roll], 9: [turn], 10: [turn], 16: [move, ...fade(true)],
    25: fade(false), 28: [busy(0), close] }, 28);
});

test("White Wolf return rolls at +5 and dismounts at +22", async t => {
  const f = passenger(t, [2876, 9869, 0]);
  f.player.getInventory().adds(5023, 1);
  await board(f, { type: "object_option", id: 7030, x: 2875, y: 9868, clickType: 1 });
  packets(f, { 0: [busy(1), ...fade(true)], 5: [roll, ...fade(false), turn], 6: [turn, turn],
    7: [turn], 22: [busy(0), close] }, 22);
});

test("a departing rider keeps the ticket through the walk-to turn", async t => {
  const f = passenger(t, [2923, 10176, 0]), p = f.player;
  p.getInventory().adds(5020, 1);
  await f.connection.dispatch([{ type: "object_option", id: 7028, x: 2923, y: 10175, clickType: 1 }]);
  f.connection.processTurnPackets();
  p.requestLogout();
  assert.ok(p.isLeavingWorld());
  h.tick(f);
  assert.equal(p.getInventory().getAmount(5020), 1);
  assert.equal(ride.riding(p), false);
});

const reply = (group, childIndex = -1) => ({
  type: "dialogue_continue", widgetId: (group << 16) | (group === 219 ? 1 : group === 229 ? 4 : 5), childIndex,
});

async function replaceAndAnswer(f, group, kind, index = -1) {
  const p = f.player;
  assert.equal(p.getPacketSender().getChatboxGroupId(), group);
  const queued = f.connection.dispatch([reply(group, index)]);
  let actions = 0;
  const count = () => { actions++; };
  const { DialogueChainBuilder, NpcDialogue, PlayerDialogue, StatementDialogue, ActionDialogue, OptionDialogue } = h.core;
  const manager = p.getDialogueManager();
  if (kind === "prompt") h.MultiChatboxPrompt.showPrompt("test", p, "Purchase?", ["One", count, "Two", count]);
  else if (kind === "options") manager.startDialogues(new DialogueChainBuilder()
    .add(new OptionDialogue(0, { executeOption: count }, "One", "Two")));
  else {
    const line = kind === "npc" ? new NpcDialogue(0, 306, "Other NPC.")
      : kind === "player" ? new PlayerDialogue(0, "Other answer.") : new StatementDialogue(0, "Other statement.");
    manager.startDialogues(new DialogueChainBuilder().add(line).add(new ActionDialogue(1, { execute: count })));
  }
  await queued;
  f.connection.processTurnPackets();
  assert.equal(actions, 0);
  await f.connection.dispatch([reply(kind === "statement" ? 229 : group, index)]);
  f.connection.processTurnPackets();
  assert.equal(actions, 1);
}

for (const kind of ["npc", "options", "prompt", "player", "statement"]) {
  test("retired Inspect reply leaves the replacement " + kind + " alone", async t => {
    const f = passenger(t);
    await h.clickObject(f, 16168, [3140, 3504]);
    if (kind === "npc") return replaceAndAnswer(f, 231, kind);
    await h.continueLine(f);
    if (kind === "options" || kind === "prompt") return replaceAndAnswer(f, 219, kind, 1);
    await h.choose(f, "Yes please.");
    await replaceAndAnswer(f, 217, kind);
  });
}

for (const timing of ["same stack", "after yield"]) {
  for (const group of [219, 217]) test("Inspect replacement " + group + " " + timing, async t => {
    const f = passenger(t);
    await h.clickObject(f, 16168, [3140, 3504]);
    if (group === 217) await h.continueLine(f);
    await f.connection.dispatch([group === 219 ? reply(231) : reply(219, 1)]);
    f.connection.processTurnPackets();
    if (timing === "after yield") await Promise.resolve();
    await replaceAndAnswer(f, group, group === 219 ? "options" : "player", group === 219 ? 1 : -1);
  });
}

for (const passes of [1, 2]) {
  test("Inspect refuses a late cancelled force across " + passes + " world passes", async t => {
    const f = passenger(t);
    await inspect(f);
    require("./minecart-force.cjs")(f.player, passes);
    await h.continueLine(f);
    assert.ok(!ride.riding(f.player));
    await inspect(f);
    await h.continueLine(f);
    assert.ok(ride.riding(f.player));
  });
}

test("departing during Inspect cannot board on Continue", async t => {
  const f = passenger(t), p = f.player;
  await inspect(f);
  await f.connection.dispatch([reply(217)]);
  p.requestLogout();
  assert.ok(p.isLeavingWorld());
  f.connection.processTurnPackets();
  h.core.World.process();
  assert.equal(p.isRegistered(), false);
  assert.ok(p.getLocation().equals(new h.core.Location(...start)));
});
