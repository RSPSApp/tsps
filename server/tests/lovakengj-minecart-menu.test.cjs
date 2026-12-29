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
  await h.setup([[1218, 3738], [1590, 3621]], { definitions: true });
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
    assert.equal(sender.getSubInterfaceAt(target), mount);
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
  logout(p) { p.onLogout(); },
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
      if (kind === "logout") assert.equal(overlay(p), undefined);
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

test("a failed shutdown flush retires unpaid and paid trips at every step", async t => {
  const { Server } = require("../dist/Server");
  const saves = h.core.GameConstants.PLAYER_PERSISTENCE;
  const exit = t.mock.method(process, "exit", () => {});
  const flush = t.mock.method(saves, "refusedAtShutdown", async () => { throw new Error("write failed"); });
  for (let offset = -1; offset < 6; offset++) {
    const f = traveller(t, false, start), p = f.player;
    if (offset < 0) await open(f, cart);
    else { await board(f); h.ticks(f, offset); }
    await Server.gracefulShutdown("test");
    assert.equal(flush.mock.callCount(), offset + 2);
    assert.equal(exit.mock.callCount(), 0);
    assert.equal(Server.isShuttingDown(), false);
    assert.equal(overlay(p), undefined);
    assert.notEqual(p.getInterfaceId(), MENU);
    assert.equal(p.getMovementQueue().isMovementBlocked(), false);
    assert.equal(p.getPacketSender().getVarbit(BUSY), 0);
    await select(f, pick(0));
    h.ticks(f, 7);
    assert.equal(landed(p), offset >= 3);
    assert.equal(p.getInventory().getAmount(COINS), offset < 0 ? 40 : 20);
    p.moveTo(new h.core.Location(...start));
    h.ticks(f, 2);
    await board(f);
    h.ticks(f, 7);
    assert.ok(landed(p));
  }
});
