const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const protocol = require("../dist/net/protocol/ClientProtocol");

const MENU = 187, ROW = (MENU << 16) | 3, COINS = 995;
const labels = "Arceuus|Farming Guild|Hosidius South|Hosidius West|Kingstown|Kourend Woodland|Lovakengj|Mount Quidamortem|Northern Tundras|Port Piscarilius|Shayzien East|Shayzien West|(Cancel)";
const pick = (childIndex) => ({ type: "dialogue_continue", widgetId: ROW, childIndex });
const cart = { type: "object_option", id: 28835, x: 1218, y: 3738, clickType: 1 };

before(async () => {
  h.key = "the_forsaken_tower";
  h.tick = h.worldTick;
  await h.setup([[1218, 3738], [1590, 3621], [1415, 3578]], { definitions: true });
});
after(() => h.teardown());

function traveller(t, free, at) {
  const f = h.actor(t, { at, stage: free ? h.quest().completionValue : 0 });
  f.player.getInventory().adds(COINS, 40);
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

async function open(f, click) {
  f.frames.length = 0;
  await f.connection.dispatch([click]);
  for (let i = 0; i < 15 && f.player.getInterfaceId() !== MENU; i++) h.tick(f);
  assert.equal(f.player.getInterfaceId(), MENU);
}

function menu(f, title) {
  const expected = [
    protocol.encodeRunClientScript(2524, [-1, -1]),
    protocol.encodeRunClientScript(217, [title, labels, 1]),
    protocol.encodeWidgetSetFlagsRangeV2(ROW, 0, 512, 1, 0),
  ];
  let index = -1;
  for (const frame of expected) {
    index = f.frames.findIndex((sent, i) => i > index && sent.equals(frame));
    assert.ok(index >= 0, title + " missing menu packet " + frame.toString("hex"));
  }
}

// Revision 243, fbaa54ea t44 and 9405d683 t6378 (187), f50eb361 t9997 (paid title).
for (const free of [false, true]) test("Lovakengj Travel shows " + (free ? "Free" : "20 coins") + " and Cancel", async (t) => {
  const f = traveller(t, free, [1218, 3737, 0]);
  await open(f, cart);
  const title = free ? "Minecart rides: Free" : "Minecart rides: 20 coins";
  menu(f, title);
  const at = f.player.getLocation().clone();
  await f.connection.dispatch([pick(12), pick(0)]);
  h.ticks(f, 6);
  assert.notEqual(f.player.getInterfaceId(), MENU);
  assert.equal(f.player.getPacketSender().getVarbit(12393), 0);
  assert.ok(f.player.getLocation().equals(at));
  assert.equal(f.player.getInventory().getAmount(COINS), 40);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  await open(f, cart);
  menu(f, title);
  assert.equal(f.player.getInventory().getItems()[0].getId(), COINS);
  await f.connection.dispatch([{ type: "widget_action", widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1 }]);
  h.tick(f);
  assert.equal(f.player.getInterfaceId(), MENU);
  await f.connection.dispatch([pick(0)]);
  h.ticks(f, 6);
  assert.ok(!f.player.getLocation().equals(at));
  assert.equal(f.player.getInventory().getAmount(COINS), free ? 40 : 20);
});

const { CreationMenu } = require("../dist/game/model/menu/CreationMenu");
const MAIN = (161 << 16) | 16, CHAT = (162 << 16) | 568;
const start = [1218, 3737, 0];

async function stale(f) {
  await f.connection.dispatch([pick(0)]);
  h.ticks(f, 6);
  assert.equal(f.player.getInventory().getAmount(COINS), 40);
  assert.ok(f.player.getLocation().equals(new h.core.Location(...start)));
  assert.notEqual(f.player.getInterfaceId(), MENU);
}

async function retry(f) {
  await open(f, cart);
  await f.connection.dispatch([pick(0)]);
  h.ticks(f, 6);
  assert.equal(f.player.getInventory().getAmount(COINS), 20);
}

for (const amount of [true, false]) for (const held of [true, false]) {
  test("A " + (held ? "held " : "same-turn ") + (amount ? "amount" : "text") + " reply retires Travel", async (t) => {
    const f = traveller(t, false, start), p = f.player, sender = p.getPacketSender();
    await open(f, cart);
    const replies = [], action = { execute(...args) { replies.push(args); } };
    if (amount) {
      p.setEnteredAmountAction(action);
      sender.sendEnterAmountPrompt("How many?");
    } else {
      p.setEnteredSyntaxAction(action);
      sender.sendEnterInputPrompt("Name?");
    }
    if (held) h.tick(f);
    assert.ok(sender.hasInputPrompt());
    const answer = amount ? { type: "dialogue_amount", amount: 4 } : { type: "dialogue_input", value: "test" };
    await f.connection.dispatch([answer, pick(0)]);
    h.tick(f);
    assert.equal(replies.length, 1);
    assert.ok(replies[0].includes(amount ? 4 : "test"));
    await stale(f);
    await retry(f);
  });
}

for (const cover of ["creation", "direct", "modal 0", "modal 3", "dialogue", "same tile"]) {
  test("An old Travel pick cannot displace " + cover, async (t) => {
    const f = traveller(t, false, start), p = f.player, sender = p.getPacketSender();
    await open(f, cart);
    let target = CHAT;
    if (cover === "creation") sender.sendCreationMenu(new CreationMenu("Make?", [995], { execute() {} }));
    if (cover === "direct") sender.sendSubInterface(CHAT, 270, 0);
    if (cover.startsWith("modal")) {
      target = MAIN;
      sender.sendSubInterface(MAIN, 94, Number(cover.at(-1)));
    }
    if (cover === "dialogue") {
      p.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "Another conversation.")));
    }
    if (cover === "same tile") p.moveTo(p.getLocation().clone());
    const mount = sender.getSubInterfaceAt(target);
    if (cover !== "same tile") assert.ok(mount);
    h.tick(f);
    await stale(f);
    assert.equal(sender.getSubInterfaceAt(target), cover === "same tile" ? undefined : mount);
    if (cover === "creation") assert.ok(p.getCreationMenu());
    p.closeInterruptibleInterfaces();
    await retry(f);
  });
}

const FADE = (161 << 16) | 1, BUSY = 12393;
const away = () => new h.core.Location(3222, 3218, 0);
const landed = p => p.getLocation().equals(new h.core.Location(1669, 3833, 0));
const overlay = p => p.getPacketSender().getSubInterfaceAt(FADE);
async function select(f, ...packets) {
  await f.connection.dispatch(packets);
  f.connection.processTurnPackets();
}
async function board(f) {
  await open(f, cart);
  h.tick(f);
  await select(f, pick(0));
  assert.ok(f.player.getMovementQueue().isMovementBlocked());
}

test("Travel respects the first action in a turn and preserves a queued first step", async t => {
  const walk = { type: "move", worldX: 1218, worldY: 3736, modifierFlags: 0 };
  for (const order of ["walk first", "pick first", "queued"]) {
    const f = traveller(t, false, start), p = f.player, movement = p.getMovementQueue();
    await open(f, cart);
    h.tick(f);
    if (order === "queued") {
      movement.addFirstStep(new h.core.Location(1218, 3736, 0));
      assert.equal(movement.hasRoute(), false);
      await select(f, pick(0));
      assert.equal(movement.size(), 1);
    } else {
      await select(f, ...(order === "walk first" ? [walk, pick(0)] : [pick(0), walk]));
    }
    assert.equal(p.getInventory().getAmount(COINS), order === "pick first" ? 20 : 40, order);
    h.ticks(f, 7);
    assert.notEqual(p.getInterfaceId(), MENU);
    assert.ok(order === "pick first" ? landed(p) : p.getLocation().equals(new h.core.Location(1218, 3736, 0)), order);
  }
});

test("only the accepted selection pays, using the current fare and inventory", async t => {
  for (const mode of ["paid", "lost", "completed", "reset"]) {
    const f = traveller(t, mode === "reset", start), p = f.player, inv = p.getInventory();
    await open(f, cart);
    if (mode === "lost") inv.delete(COINS, 21);
    if (mode === "completed") h.quest().setStage(p, h.quest().completionValue);
    if (mode === "reset") h.quest().setStage(p, 0);
    await select(f, pick(0), pick(0));
    const balance = mode === "lost" ? 19 : mode === "completed" ? 40 : 20;
    assert.equal(inv.getAmount(COINS), balance, mode);
    h.ticks(f, 7);
    assert.equal(inv.getAmount(COINS), balance);
    assert.equal(landed(p), mode !== "lost");
  }
});

const exits = {
  death(p) { p.setHitpoints(0); p.appendDeath(); },
  cancelled(p) { h.core.TaskManager.cancelTasks(p); },
  same(p) { p.moveTo(p.getLocation().clone()); },
  displaced(p) { p.getLocation().setX(p.getLocation().getX() + 1); },
  forced(p) {
    const { TaskManager, ForceMovementTask, ForceMovement, Location } = h.core;
    TaskManager.submit(new ForceMovementTask(p, 4, new ForceMovement(p.getLocation().clone(), new Location(1, 0, 0), 0, 30, 0, -1)));
    assert.ok(p.getForceMovement());
  },
};
for (const kind of [...Object.keys(exits), "NORMAL", "ANCIENT", "ARCEUUS", "LUNAR", "LEVER", "LADDER_UP",
  "LADDER_DOWN", "TELE_TAB", "TELE_SCROLL", "PURO_PURO"]) {
  test("Travel yields to " + kind + " throughout the ride", async t => {
    for (let offset = 0; offset < 6; offset++) {
      const f = traveller(t, false, start), p = f.player;
      await board(f);
      h.ticks(f, offset);
      assert.equal(landed(p), offset >= 3);
      if (exits[kind]) exits[kind](p);
      else h.core.TeleportHandler.teleport(p, away(), h.core.TeleportType[kind], false);
      h.tick(f);
      assert.equal(overlay(p), undefined, "interrupted at +" + offset);
      h.ticks(f, 13);
      assert.equal(overlay(p), undefined, "fade at +" + offset);
      assert.equal(p.getMovementQueue().isMovementBlocked(), false, "movement at +" + offset);
      if (!exits[kind]) assert.ok(p.getLocation().equals(away()), kind);
      else if (kind !== "death") {
        assert.equal(p.getInventory().getAmount(COINS), 20);
        assert.equal(p.getLocation().getY(), offset >= 3 ? 3833 : 3737);
      }
      assert.equal(p.getPacketSender().getVarbit(BUSY), 0, "busy at +" + offset);
    }
  });
}

for (const kind of ["logout", "lost connection", "lost connection in combat", "shutdown"]) {
  for (const offset of [0, 1, 2, 3, 4, 5]) test(kind + " lands the passenger once at +" + offset, async t => {
    const f = traveller(t, false, start), p = f.player, sender = p.getPacketSender();
    const attacker = kind === "lost connection in combat" ? traveller(t, false, start).player : null;
    await board(f);
    const move = t.mock.method(p, "moveTo");
    h.ticks(f, offset);
    if (kind.startsWith("lost")) p.getSession().getChannel().readyState = 3;
    if (kind === "lost connection in combat") {
      p.getCombat().setUnderAttack(attacker);
      assert.ok(p.inLogoutCombat());
      h.tick(f);
      assert.ok(landed(p));
      assert.equal(overlay(p), undefined);
      p.onLogout();
    } else if (kind === "shutdown") h.PM.emitServerShutdown({ timestamp: Date.now() });
    else p.onLogout();
    assert.ok(landed(p));
    assert.equal(overlay(p), undefined);
    assert.equal(sender.getVarbit(6719), 0);
    assert.equal(sender.getVarbit(BUSY), 0);
    assert.equal(p.getMovementQueue().isMovementBlocked(), false);
    h.ticks(f, 7);
    assert.equal(move.mock.callCount(), 1);
    assert.equal(p.getInventory().getAmount(COINS), 20);
  });
}

test("shutdown lands before cleanup and leaves a newer fade and busy write alone", async t => {
  const f = traveller(t, true, start), p = f.player, sender = p.getPacketSender();
  await board(f);
  h.tick(f);
  const mount = sender.mountSubInterface(FADE, 174, 1);
  sender.sendVarbit(BUSY, 1);
  const write = sender.getBusyWrites();
  const move = p.moveTo;
  t.mock.method(p, "moveTo", function(to) {
    assert.equal(sender.getVarbit(6719), 2);
    return move.call(this, to);
  });
  h.PM.emitServerShutdown({ timestamp: Date.now() });
  assert.ok(landed(p));
  h.ticks(f, 7);
  assert.equal(sender.getVarbit(6719), 0);
  assert.equal(sender.getBusyWrites(), write);
  assert.equal(overlay(p), mount);
});

for (const kind of ["death", "same", "displaced", "forced", "teleport"]) {
  test("shutdown cannot resume a ride interrupted by " + kind, async t => {
    const f = traveller(t, false, start), p = f.player;
    await board(f);
    if (kind === "teleport") h.core.TeleportHandler.teleport(p, away(), h.core.TeleportType.NORMAL, false);
    else exits[kind](p);
    const at = p.getLocation().clone();
    h.PM.emitServerShutdown({ timestamp: Date.now() });
    assert.ok(p.getLocation().equals(at));
    assert.equal(overlay(p), undefined);
  });
}

for (const offset of [-1, 0, 1, 2, 3, 4, 5]) {
  test("a failed shutdown flush " + (offset < 0 ? "retires the unpaid list" : "lands once at +" + offset), async t => {
    const { Server } = require("../dist/Server");
    const saves = h.core.GameConstants.PLAYER_PERSISTENCE;
    const exit = t.mock.method(process, "exit", () => {});
    const flush = t.mock.method(saves, "refusedAtShutdown", async () => { throw new Error("write failed"); });
    const f = traveller(t, false, start), p = f.player;
    if (offset < 0) await open(f, cart);
    else { await board(f); h.ticks(f, offset); }
    const move = t.mock.method(p, "moveTo");
    await Server.gracefulShutdown("test");
    assert.equal(flush.mock.callCount(), 1);
    assert.equal(exit.mock.callCount(), 0);
    assert.equal(Server.isShuttingDown(), false);
    assert.equal(overlay(p), undefined);
    assert.notEqual(p.getInterfaceId(), MENU);
    assert.equal(p.getMovementQueue().isMovementBlocked(), false);
    assert.equal(p.getPacketSender().getVarbit(BUSY), 0);
    await select(f, pick(0));
    h.ticks(f, 7);
    assert.equal(landed(p), offset >= 0);
    assert.equal(move.mock.callCount(), Number(offset >= 0 && offset < 3));
    assert.equal(p.getInventory().getAmount(COINS), offset < 0 ? 40 : 20);
    p.moveTo(new h.core.Location(...start));
    h.ticks(f, 2);
    await board(f);
    h.ticks(f, 7);
    assert.ok(landed(p));
  });
}

const fadeFrame = args => protocol.encodeWidgetOpenSub(FADE, 174, 1, { postScripts: [{ scriptId: 948, args }] });
const clear = protocol.encodeWidgetRunScript(2249, [(303 << 16) | 1]);
const hide = protocol.encodeWidgetSetHidden((303 << 16) | 5, true);
const text = protocol.encodeWidgetSetText((174 << 16) | 4, "");
const sound = protocol.encodeSound(1112, { loops: 1, delay: 5 });
const busy = value => protocol.encodeVarbit(BUSY, value);
const sent = (f, packet) => f.frames.filter(frame => frame.equals(packet)).length;

// f50eb361 t9997-10009, fbaa54ea t44-55, 8292afa5 t114-123 and 9405d683 t6378-90.
for (const free of [false, true]) test("recorded " + (free ? "free" : "paid") + " ride packets by tick", async t => {
  const f = traveller(t, free, start), p = f.player;
  await open(f, cart);
  assert.equal(sent(f, busy(1)), 0);
  h.tick(f);
  assert.equal(sent(f, busy(1)), 1);
  const expected = [
    [protocol.encodeRunClientScript(2158), text, fadeFrame([0, 255, 0, 0, 50]), hide, clear, protocol.encodeWidgetCloseSub(MAIN)],
    [protocol.encodeVarbit(6719, 2)], [sound], [],
    [protocol.encodeVarbit(6719, 0), busy(0), text, fadeFrame([0, 0, 0, 255, 50]), hide, clear],
    [], [protocol.encodeWidgetCloseSub(FADE)], [],
  ];
  const relevant = [...expected.flat(), busy(1)];
  for (const [tick, packets] of expected.entries()) {
    f.frames.length = 0;
    if (!tick) await select(f, pick(0));
    else h.tick(f);
    assert.deepEqual(f.frames.filter(frame => relevant.some(packet => frame.equals(packet))), packets, "tick +" + tick);
    assert.equal(landed(p), tick >= 3);
    assert.equal(p.getPacketSender().getVarbit(BUSY), Number(tick < 4));
    assert.equal(overlay(p)?.groupId, tick < 6 ? 174 : undefined);
  }
});

test("prior and replacement fades and boss bars survive both transitions", async t => {
  for (const layer of ["fade", "boss"]) for (const offset of [-1, 0, 3, 4]) {
    const f = traveller(t, true, start), p = f.player, out = p.getPacketSender();
    let mount;
    function replace() {
      if (layer === "fade") mount = out.mountSubInterface(FADE, 174, 1);
      else h.PM.emitCustomEvent("boss-hud:show", { player: p, npcId: 100, current: 10, maximum: 20 });
    }
    if (offset < 0) replace();
    await board(f);
    if (offset >= 0) {
      h.ticks(f, offset);
      replace();
      f.frames.length = 0;
    }
    h.ticks(f, 7);
    assert.ok(landed(p));
    assert.equal(sent(f, clear), 0);
    assert.equal(sent(f, hide), 0);
    if (mount) {
      assert.equal(overlay(p), mount);
      assert.equal(sent(f, text), 0);
    } else {
      f.frames.length = 0;
      h.PM.emitCustomEvent("boss-hud:reopen", { player: p });
      const open = protocol.encodeWidgetRunScript(2376, [0, 2, 4, 5, 8, 10, 21, 14, 15, 16, 9, 6, 7, 12, 19, 20, 17, 18, 3]
        .map(child => (303 << 16) | child));
      assert.equal(sent(f, open), 1);
    }
  }
});

const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
for (const arrival of [false, true]) {
  test("a later movement hold " + (arrival ? "on ANCIENT arrival" : "at +3") + " settles busy once", async t => {
    for (const busyVarbit of [false, true]) {
      const f = traveller(t, false, start), p = f.player;
      await board(f);
      h.ticks(f, arrival ? 1 : 3);
      f.frames.length = 0;
      const run = () => runner.run({ player: p }, [{ wait: 10 }], { busyVarbit });
      if (arrival) h.core.TeleportHandler.teleport(p, away(), h.core.TeleportType.ANCIENT, false, run);
      else run();
      h.ticks(f, 8);
      assert.ok(runner.isBusy(p));
      assert.equal(sent(f, busy(0)), 0);
      assert.equal(p.getPacketSender().getVarbit(BUSY), 1);
      h.ticks(f, 12);
      assert.ok(!runner.isBusy(p));
      assert.equal(sent(f, busy(0)), 1);
      assert.equal(p.getPacketSender().getVarbit(BUSY), 0);
    }
  });
}

test("a busy bank, modal, setting or packed write keeps its own lifetime", async t => {
  for (const kind of ["bank", "modal", "setting", "packed"]) {
    const f = traveller(t, false, start), p = f.player, out = p.getPacketSender();
    await board(f);
    h.tick(f);
    f.frames.length = 0;
    if (kind === "bank") p.getBank(0).open();
    if (kind === "modal") out.setBusyModal(true);
    if (kind === "setting") h.PM.emitCustomEvent("settings:setting-clicked", { player: p, settingId: 389, handled: false });
    if (kind === "packed") out.sendConfig(3077, 1 << 16);
    h.ticks(f, 7);
    assert.ok(landed(p), kind);
    assert.equal(sent(f, busy(0)), 0, kind);
    assert.equal(out.getVarbit(BUSY), 1);
    if (kind === "bank") assert.equal(p.getInterfaceId(), 12);
    if (kind === "setting") {
      await select(f, { type: "dialogue_amount", amount: 37 });
      assert.equal(out.getVarbit(11031), 37);
      assert.equal(out.getVarbit(BUSY), 0);
    }
  }
});

const button = (groupId, childId) => ({ type: "widget_action", groupId, childId, widgetId: (groupId << 16) | childId, buttonNum: 1 });
test("side actions, repeat Travel, Escape and walking leave the paid trip intact", async t => {
  const orb = h.core.CacheDefinitions.getComponentId("orbs:prayerbutton");
  for (const packet of [button(161, 62), button(541, 9), button(orb >>> 16, orb & 65535), { type: "emote", index: 0 },
    cart, { type: "interface_close" }, { type: "move", worldX: 1218, worldY: 3736, modifierFlags: 0 }]) {
    const f = traveller(t, false, start), p = f.player;
    await board(f);
    assert.equal(p.getInventory().get(0).getId(), COINS);
    await select(f, packet);
    h.tick(f);
    assert.equal(overlay(p)?.groupId, 174);
    assert.equal(p.getPacketSender().getVarbit(BUSY), 1);
    h.ticks(f, 7);
    assert.ok(landed(p), packet.type);
    assert.equal(p.getInventory().getAmount(COINS), 20);
    assert.equal(p.getPacketSender().getVarbit(BUSY), 0);
  }
});

test("unwatched menu lifetime works without a mounted main", async t => {
  const f = traveller(t, false, start), p = f.player;
  p.setPlayerBot(true);
  assert.ok(p.isUnwatchedBot());
  await open(f, cart);
  assert.equal(p.getPacketSender().getSubInterfaceAt(MAIN), undefined);
  p.setInterfaceId(-1);
  p.setInterfaceId(MENU);
  await stale(f);
  await board(f);
  h.ticks(f, 7);
  assert.ok(landed(p));
  assert.equal(p.getPacketSender().getVarbit(BUSY), 0);
});

test("a same-turn chat reply during the ride still reaches its own prompt", async t => {
  for (const amount of [false, true]) {
    const f = traveller(t, false, start), p = f.player, out = p.getPacketSender();
    await board(f);
    const replies = [], action = { execute(...args) { replies.push(args); } };
    if (amount) {
      p.setEnteredAmountAction(action);
      out.sendEnterAmountPrompt("How many?");
    } else {
      p.setEnteredSyntaxAction(action);
      out.sendEnterInputPrompt("Name?");
    }
    await select(f, amount ? { type: "dialogue_amount", amount: 4 } : { type: "dialogue_input", value: "test" }, pick(0));
    h.ticks(f, 7);
    assert.equal(replies.length, 1);
    assert.ok(replies[0].includes(amount ? 4 : "test"));
    assert.ok(landed(p));
    assert.equal(p.getInventory().getAmount(COINS), 20);
  }
});

test("a chatbox mount on 162:568 retires an unpaid list even with overlay type", async t => {
  const f = traveller(t, false, start), out = f.player.getPacketSender();
  await open(f, cart);
  h.tick(f);
  const cover = out.mountSubInterface(CHAT, 270, 1);
  await stale(f);
  assert.equal(out.getSubInterfaceAt(CHAT), cover);
  assert.equal(out.getVarbit(BUSY), 0);
});

test("an unset extra health bar is initialised, an active one is preserved", async t => {
  for (const state of [-1, 1]) {
    const f = traveller(t, false, start), out = f.player.getPacketSender();
    out.sendConfig(5991, state);
    await board(f);
    h.ticks(f, 7);
    assert.equal(out.getVarp(5991), state === 1 ? 1 : 0);
    assert.equal(sent(f, clear), state === 1 ? 0 : 2);
  }
});

for (const kind of ["early hold", "late hold", "same", "forced", "walk back"]) {
  test("without a reply Travel retires after " + kind + " and permits a fresh trip", async t => {
    const f = traveller(t, false, start), p = f.player, out = p.getPacketSender();
    await open(f, cart);
    if (kind !== "early hold") h.tick(f);
    if (kind.endsWith("hold")) runner.run({ player: p }, [{ wait: 4 }], { busyVarbit: false });
    else if (kind === "walk back") p.getMovementQueue().addFirstStep(new h.core.Location(1218, 3736, 0));
    else exits[kind](p);
    h.ticks(f, 2);
    assert.equal(out.getSubInterfaceAt(MAIN), undefined);
    assert.notEqual(p.getInterfaceId(), MENU);
    if (kind.endsWith("hold")) {
      assert.ok(runner.isBusy(p));
      assert.equal(out.getVarbit(BUSY), Number(kind === "late hold"));
    }
    if (kind === "walk back") {
      assert.equal(p.getLocation().getY(), 3736);
      p.getMovementQueue().addFirstStep(new h.core.Location(...start));
    }
    h.ticks(f, 10);
    assert.equal(out.getVarbit(BUSY), 0);
    if (kind === "forced") p.moveTo(new h.core.Location(...start));
    await stale(f);
    await retry(f);
  });
}

test("a hold released between ticks still invalidates the pick", async t => {
  const f = traveller(t, false, start), movement = f.player.getMovementQueue();
  await open(f, cart);
  h.tick(f);
  movement.setBlockMovement(true);
  movement.setBlockMovement(false);
  await stale(f);
  await retry(f);
});

const restoreChat = protocol.encodeRunClientScript(2158), closeList = protocol.encodeWidgetCloseSub(MAIN);
// 68af9cfd, normal world 662, revision 241, t6174-77 and t6205-08.
for (const end of ["continue", "walk", "replacement", "direct close", "later writer"]) {
  test("same-station refusal owns busy until " + end, async t => {
    const f = traveller(t, false, [1416, 3578, 0]), p = f.player, out = p.getPacketSender();
    const npc = h.spawn(f, 12707, [1415, 3578, 0]);
    await open(f, { type: "npc_option", index: npc.getIndex(), clickType: 3 });
    h.tick(f);
    assert.equal(sent(f, busy(1)), 1);
    f.frames.length = 0;
    await select(f, pick(11));
    h.ticks(f, 2);
    assert.equal(out.getSubInterfaceAt(CHAT)?.groupId, 231);
    const expected = [restoreChat, protocol.encodeWidgetOpenSub(CHAT, 231, 0), closeList];
    assert.deepEqual(f.frames.filter(frame => expected.some(packet => frame.equals(packet))), expected);
    assert.equal(sent(f, busy(0)), 0);
    assert.equal(out.getVarbit(BUSY), 1);
    assert.equal(overlay(p), undefined);
    assert.equal(p.getInventory().getAmount(COINS), 40);
    if (end === "later writer") out.sendVarbit(BUSY, 1);
    if (end === "walk") await select(f, { type: "move", worldX: 1417, worldY: 3578, modifierFlags: 0 });
    else if (end === "direct close") out.closeSubInterfaceMount(out.getSubInterfaceAt(CHAT));
    else if (end === "replacement") out.mountSubInterface(CHAT, 231, 0);
    else await select(f, { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 });
    h.ticks(f, 2);
    assert.equal(sent(f, busy(0)), Number(end !== "later writer"));
    assert.equal(out.getVarbit(BUSY), Number(end === "later writer"));
    assert.equal(out.getSubInterfaceAt(CHAT)?.groupId, end === "replacement" ? 231 : undefined);
  });
}

// 4bbd86b7, normal world 343, revision 243, t9430-36.
for (const free of [false, true]) test("Inventory drink restores chat once, free=" + free, async t => {
  const f = traveller(t, free, start), p = f.player, out = p.getPacketSender();
  p.getInventory().set(18, new h.core.Item(12625, 1));
  await open(f, cart);
  h.ticks(f, 4);
  await select(f, button(161, 62));
  h.ticks(f, 2);
  assert.equal(out.getSubInterfaceAt(MAIN)?.groupId, MENU);
  assert.equal(out.getVarbit(BUSY), 1);
  assert.equal(sent(f, restoreChat), 0);
  f.frames.length = 0;
  await select(f, { ...button(149, 0), buttonNum: 2, slot: 18, itemId: 12625 });
  h.tick(f);
  assert.equal(p.getInventory().get(18).getId(), 12627);
  assert.equal(out.getSubInterfaceAt(MAIN), undefined);
  assert.equal(out.getVarbit(BUSY), 0);
  const expected = [busy(0), closeList, restoreChat];
  assert.deepEqual(f.frames.filter(frame => expected.some(packet => frame.equals(packet))), expected);
  await stale(f);
});

test("World removal lands a paid Lovakengj passenger before disconnect tears down the fade", async t => {
  const f = traveller(t, false, start), p = f.player, out = p.getPacketSender();
  await board(f);
  h.tick(f);
  const mount = overlay(p), closed = [], closeMount = out.closeSubInterfaceMount;
  assert.equal(mount?.groupId, 174);
  t.mock.method(out, "closeSubInterfaceMount", function(layer) {
    if (layer === mount) closed.push(landed(p));
    return closeMount.call(this, layer);
  });
  p.requestLogout();
  h.core.World.process();
  assert.equal(p.isRegistered(), false);
  assert.deepEqual(closed, [true]);
  assert.equal(p.getInventory().getAmount(COINS), 20);
});

test("a queued selection belongs to the old list even if Travel reopens before dispatch", async t => {
  const f = traveller(t, false, start), p = f.player;
  await open(f, cart);
  await f.connection.dispatch([pick(0)]);
  const travel = require("../plugins/world/lovakengjminecarts/Travel.LovakengjMinecarts");
  travel.openMenu(p, null);
  const replacement = p.getPacketSender().getSubInterfaceAt(MAIN);
  f.connection.processTurnPackets();
  h.tick(f);
  assert.ok(replacement);
  assert.equal(p.getPacketSender().getSubInterfaceAt(MAIN), replacement);
  assert.equal(p.getInventory().getAmount(COINS), 40);
  await select(f, pick(0));
  h.ticks(f, 6);
  assert.ok(landed(p));
});

test("Continue queued before the same-station refusal cannot dismiss it", async t => {
  const f = traveller(t, false, start), out = f.player.getPacketSender();
  await open(f, cart);
  const next = () => ({ type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 });
  await select(f, pick(1), next());
  h.tick(f);
  assert.equal(out.getSubInterfaceAt(CHAT)?.groupId, 231);
  assert.equal(out.getVarbit(BUSY), 1);
  await select(f, next());
  h.tick(f);
  assert.equal(out.getVarbit(BUSY), 0);
});

test("a later minimap disable survives the Lovakengj return fade", async t => {
  const f = traveller(t, false, start), out = f.player.getPacketSender();
  await board(f);
  h.tick(f);
  assert.equal(out.getVarbit(6719), 2);
  out.sendVarbit(6719, 2);
  h.ticks(f, 6);
  assert.equal(out.getVarbit(6719), 2);
});

for (const passes of [1, 2]) {
  test("Lovakengj refuses a late cancelled force across " + passes + " world passes", async t => {
    const f = traveller(t, false, start);
    await open(f, cart);
    // Arm a new list behind the repeating task so even its first check sees the cleared force.
    const travel = require("../plugins/world/lovakengjminecarts/Travel.LovakengjMinecarts");
    require("./minecart-force.cjs")(f.player, passes, passes === 2 ? () => travel.openMenu(f.player, null) : undefined);
    await stale(f);
    await retry(f);
  });
}

test("an interface stop cancels unpaid Travel and its queued reply", async t => {
  const f = traveller(t, false, start);
  await open(f, cart);
  await f.connection.dispatch([pick(0)]);
  f.player.interactionCleared("interface");
  f.connection.processTurnPackets();
  await stale(f);
  await retry(f);
});

test("malformed Forsaken Tower stages never grant a waiver or rewrite the save", async t => {
  for (const value of ["11", 11.5, 12, [11]]) {
    const f = traveller(t, false, start), p = f.player;
    p.setAttribute("quest.the_forsaken_tower.stage", value);
    await open(f, cart);
    menu(f, "Minecart rides: 20 coins");
    await select(f, pick(0));
    h.ticks(f, 6);
    assert.equal(p.getInventory().getAmount(COINS), 20);
    assert.deepEqual(p.getAttribute("quest.the_forsaken_tower.stage"), value);
  }
});

test("a retired refusal cannot continue another NPC", async t => {
  const f = traveller(t, false, start), p = f.player;
  await open(f, cart);
  await select(f, pick(1));
  h.tick(f);
  assert.equal(p.getPacketSender().getSubInterfaceAt(CHAT)?.groupId, 231);
  const next = () => ({ type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 });
  await f.connection.dispatch([next()]);
  let actions = 0;
  p.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder()
    .add(new h.core.NpcDialogue(0, 306, "Other conversation."))
    .add(new h.core.ActionDialogue(1, { execute() { actions++; } })));
  f.connection.processTurnPackets();
  assert.equal(actions, 0);
  await select(f, next());
  assert.equal(actions, 1);
});

test("a queued destination cannot charge a departing player", async t => {
  const f = traveller(t, false, start), p = f.player;
  await open(f, cart);
  await f.connection.dispatch([pick(0)]);
  p.requestLogout();
  assert.ok(p.isLeavingWorld());
  f.connection.processTurnPackets();
  assert.equal(p.getInventory().getAmount(COINS), 40);
});
