// Run after yarn build. The crew, map marker, optional fare question and music all use the real packet path.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { encodeRunClientScript, encodeWidgetRunScript, encodeWidgetSetHidden, encodeWidgetSetText, encodePlaySong, encodePlayJingle, SONG_NO_FADES } = require("../dist/net/protocol/ClientProtocol");

before(async () => {
  h.key = "lost_city";
  await h.setup([[2954, 3154], [2760, 3236], [2674, 3141], [3064, 3001]], { definitions: true });
});
after(() => h.teardown());

const COINS = 995;
const KHAZARD = { type: "widget_action", widgetId: (72 << 16) | 3, groupId: 72, childId: 3, buttonNum: 1, slot: 11, itemId: -1 };

// dcbee996 t699 and 82b648e3 t1746: 400 coins, silence with zero fades, then Quick Sail on the map click.
// Also exercise the same departure with the confirmation warning still enabled.
for (const [port, at, crew, skip] of [
  ["Musa Point", [2954, 3154, 0], [2955, 3154, 0], true],
  ["Brimhaven", [2760, 3236, 0], [2760, 3239, 0], false],
]) {
  test(`Quick Sail plays once at payment from ${port}`, async (t) => {
    const f = h.actor(t, { at, done: [], attributes: { "charter-ships:skip-confirmation": skip } });
    const { player, connection } = f;
    player.getInventory().adds(COINS, 1000);
    const npc = h.spawn(f, 1331, crew);
    npc.getMovementQueue().setBlockMovement(true);
    h.ticks(f, 3);
    const session = player.getSession();
    const frames = [];
    const send = session.sendClientPacket.bind(session);
    const sent = t.mock.method(session, "sendClientPacket", (packet, ...args) => {
      frames.push([f.tick, packet]);
      return send(packet, ...args);
    });
    const music = () => sent.mock.calls.map(({ arguments: [packet] }) => packet)
      .filter((packet) => packet[0] === encodePlaySong(0)[0] || packet[0] === encodePlayJingle(0)[0]);
    const clickType = npc.getCurrentDefinition(player).getActions().indexOf("Charter") + 1;
    await connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType }]);
    for (let i = 0; i < 10 && player.getInterfaceId() !== 72; i++) h.tick(f);
    assert.equal(player.getInterfaceId(), 72);
    await connection.dispatch([KHAZARD]);
    h.tick(f);
    const mapClosed = f.tick;
    if (!skip) {
      assert.equal(player.getInventory().getAmount(COINS), 1000);
      assert.ok(!music().some((packet) => packet[0] === encodePlayJingle(0)[0]));
      await acceptFare(f);
    }
    assert.equal(player.getInventory().getAmount(COINS), 600);
    const packets = music();
    const index = packets.findIndex((packet) => packet[0] === encodePlayJingle(0)[0]);
    assert.ok(index > 0, "song before the jingle");
    assert.deepEqual(packets[index - 1], encodePlaySong(147, SONG_NO_FADES));
    assert.deepEqual(packets[index], encodePlayJingle(171, 4500));
    const payment = f.tick;
    h.ticks(f, 6);
    // dcbee996 t699 and 5ed5d2d9 t11526: restore chat on map close, never again on Yes.
    const restore = encodeRunClientScript(2158);
    assert.deepEqual(frames.filter(([, packet]) => packet.equals(restore)).map(([at]) => at), [mapClosed]);
    // dcbee996 t699/703 and 5ed5d2d9 t11528/11532, on both owned fades.
    for (const expected of [
      encodeWidgetSetText((174 << 16) | 4, ""),
      encodeWidgetSetHidden((303 << 16) | 5, true),
      encodeWidgetRunScript(2249, [(303 << 16) | 1]),
    ]) {
      assert.deepEqual(frames.filter(([, packet]) => packet.equals(expected)).map(([at]) => at - payment), [0, 4]);
    }
    assert.equal(music().filter((packet) => packet[0] === encodePlayJingle(0)[0]).length, 1);
    const tile = player.getLocation();
    assert.deepEqual([tile.getX(), tile.getY(), tile.getZ()], [2674, 3141, 1]);
  });
}

const { CreationMenu } = require("../dist/game/model/menu/CreationMenu");
const CHAT = (162 << 16) | 568, MAIN = (161 << 16) | 16, FADE = (161 << 16) | 1;
const YES = { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 };
const inventory = { ...KHAZARD, groupId: 161, childId: 62, widgetId: (161 << 16) | 62, slot: 0, itemId: COINS };

async function open(f) {
  const npc = f.npcs[0];
  const clickType = npc.getCurrentDefinition(f.player).getActions().indexOf("Charter") + 1;
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType }]);
  for (let i = 0; i < 10 && f.player.getInterfaceId() !== 72; i++) h.tick(f);
  assert.equal(f.player.getInterfaceId(), 72);
}

async function acceptFare(f) {
  assert.equal(f.player.getDialogueManager().getCurrent().getOptions()[0], "Yes.");
  await f.connection.dispatch([{ ...YES }]);
  h.tick(f);
}

async function passenger(t, phase) {
  const f = h.actor(t, { at: [2954, 3154, 0], done: [] });
  f.player.getInventory().adds(COINS, 1000);
  h.spawn(f, 1331, [2955, 3154, 0]).getMovementQueue().setBlockMovement(true);
  h.ticks(f, 3);
  await open(f);
  if (phase !== "map") {
    await f.connection.dispatch([KHAZARD]);
    h.tick(f);
    assert.match(f.player.getDialogueManager().getCurrent()?.getTitle(), /Khazard/);
  }
  if (phase === "paid") {
    await acceptFare(f);
    assert.equal(f.player.getInventory().getAmount(COINS), 600);
  }
  return f;
}

// Hold only delivery. ClientConnection records the mount when the packet enters the queue.
for (const source of ["marker", "side list", "fare"]) {
  test("queued " + source + " cannot select a replacement charter window", async (t) => {
    const fare = source === "fare";
    const f = await passenger(t, "map");
    const { player, connection } = f, sender = player.getPacketSender();
    if (fare) {
      await connection.dispatch([{ ...KHAZARD }]);
      h.tick(f);
    }
    const widgetId = h.core.CacheDefinitions.getComponentId("chartering_menu_side:list_content");
    const packet = fare ? YES : source === "marker" ? KHAZARD
      : { ...KHAZARD, widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, slot: 10 };
    const target = fare ? CHAT : source === "marker" ? MAIN : (161 << 16) | 74;
    const original = sender.getSubInterfaceAt(target);
    assert.ok(original);
    await connection.dispatch([{ ...packet }]);
    const held = connection.turnPackets.splice(0);
    assert.equal(held.length, 1);
    sender.sendInterfaceRemoval();
    await open(f);
    if (fare) {
      await connection.dispatch([{ ...KHAZARD }]);
      h.tick(f);
    }
    const replacement = sender.getSubInterfaceAt(target);
    assert.ok(replacement && replacement !== original);
    connection.turnPackets.push(...held);
    h.tick(f);
    assert.equal(player.getInventory().getAmount(COINS), 1000);
    assert.equal(sender.getSubInterfaceAt(target), replacement);
    await connection.dispatch([{ ...packet }]);
    h.tick(f);
    if (!fare) {
      assert.equal(player.getInventory().getAmount(COINS), 1000);
      await connection.dispatch([{ ...YES }]);
      h.tick(f);
    }
    assert.equal(player.getInventory().getAmount(COINS), 600);
  });
}

test("a fare reply queued without a chatbox cannot answer the next question", async (t) => {
  const f = await passenger(t, "map");
  await f.connection.dispatch([{ ...KHAZARD }, { ...YES }]);
  h.tick(f);
  assert.equal(f.player.getInventory().getAmount(COINS), 1000);
  await acceptFare(f);
  assert.equal(f.player.getInventory().getAmount(COINS), 600);
});

test("a replacement group 219 owner receives its own reply", async (t) => {
  const f = await passenger(t, "map");
  const { player, connection } = f;
  await connection.dispatch([{ ...KHAZARD }]);
  h.tick(f);
  assert.ok(player.getPacketSender().getSubInterfaceAt(CHAT));
  let answers = 0;
  const question = new h.core.OptionDialogue(0, { executeOption() { answers++; } }, "Yes", "No");
  player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(question), {});
  await connection.dispatch([{ ...YES }]);
  connection.processTurnPackets();
  assert.equal(answers, 1);
  assert.equal(player.getInventory().getAmount(COINS), 1000);
});

function force(p) {
  const task = new h.core.ForceMovementTask(p, 5,
    new h.core.ForceMovement(p.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 150, 1, 819));
  h.core.TaskManager.submit(task);
  return task;
}

function crandor(t) {
  const f = h.actor(t, { at: [2954, 3154, 0], done: [] });
  h.spawn(f, 1331, [2955, 3154, 0]).getMovementQueue().setBlockMovement(true);
  h.ticks(f, 3);
  const out = f.player.getPacketSender();
  out.sendConfig(h.core.CacheDefinitions.getVarpId("dragonquest"), 5);
  const charter = require("../plugins/world/CharterShips.plugin")._test;
  const rows = charter.destinations();
  const destination = rows.find((row) => row.slug === "crandor");
  const marker = { ...KHAZARD, slot: 2 * destination.index + 1 };
  const restores = [];
  const send = out.sendClientScript.bind(out);
  t.mock.method(out, "sendClientScript", (id, ...args) => {
    if (id === 2158) restores.push([f.player.getInterfaceId(), h.shown(f)]);
    return send(id, ...args);
  });
  return { f, charter, destination, marker, restores };
}

test("Crandor restores chat once between closing the charter map and refusing passage", async (t) => {
  const { f, marker, restores } = crandor(t);
  await open(f);
  await f.connection.dispatch([marker]);
  h.tick(f);
  assert.equal(f.player.getInterfaceId(), -1);
  const out = f.player.getPacketSender();
  assert.equal(out.getSubInterfaceAt(MAIN), undefined);
  assert.equal(out.getSubInterfaceAt((161 << 16) | 74), undefined);
  assert.match(h.shown(f)?.text, /Crandor/i);
  assert.deepEqual(restores, [[-1, null]]);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  assert.equal(out.getSubInterfaceAt(CHAT), undefined);
  assert.equal(restores.length, 1);
});

test("direct Crandor choice under an amount prompt does not restore chat", async (t) => {
  const { f, charter, destination, restores } = crandor(t);
  await open(f);
  f.player.setEnteredAmountAction({ execute() {} });
  f.player.getPacketSender().sendEnterAmountPrompt("How many?");
  // Crandor has id zero, so Charter-to cannot remember it as the previous port.
  assert.ok(charter.choose(f.player, destination));
  h.tick(f);
  assert.match(h.shown(f)?.text, /Crandor/i);
  await h.continueLine(f);
  assert.deepEqual(restores, []);
});

test("a stale Crandor marker neither restores chat nor opens the refusal", async (t) => {
  const { f, marker, restores } = crandor(t);
  await open(f);
  await f.connection.dispatch([marker]);
  force(f.player).stop();
  f.connection.processTurnPackets();
  assert.equal(h.shown(f), null);
  assert.deepEqual(restores, []);
});

test("direct Charter-to does not restore chat for a map covered by an amount prompt", async (t) => {
  const f = await passenger(t, "map"), player = f.player;
  const charter = require("../plugins/world/CharterShips.plugin")._test;
  player.setAttribute(charter.PREVIOUS_DESTINATION_ATTRIBUTE, charter.destinations()[5].id);
  player.setEnteredAmountAction({ execute() {} });
  const out = player.getPacketSender();
  out.sendEnterAmountPrompt("How many?");
  const scripts = t.mock.method(out, "sendClientScript");
  const definition = { getName: () => "Trader Crewmember", getActions: () => ["Charter-to Port Khazard"] };
  const event = { player, npc: f.npcs[0], definition, clickType: 1 };
  charter.charterToLast(event);
  assert.ok(event.handled);
  assert.match(player.getDialogueManager().getCurrent()?.getTitle(), /Khazard/);
  assert.ok(!scripts.mock.calls.some((call) => call.arguments[0] === 2158));
});

for (const phase of ["map", "fare", "paid"]) {
  test(phase + " during world removal keeps the original payment state", async (t) => {
    const f = await passenger(t, phase), p = f.player;
    if (phase !== "paid") await f.connection.dispatch([phase === "map" ? KHAZARD : YES]);
    p.requestLogout();
    assert.ok(p.isLeavingWorld());
    f.connection.processTurnPackets();
    assert.equal(p.getDialogueManager().isAwaitingAnswer(), false);
    h.core.World.process();
    assert.ok(!p.isRegistered());
    assert.equal(p.getInventory().getAmount(COINS), phase === "paid" ? 600 : 1000);
    if (phase === "paid") assert.ok(p.getLocation().equals(deck()));
  });
}

for (const phase of ["map", "fare"]) {
  const click = phase === "map" ? KHAZARD : YES;
  for (const interruption of ["stopped force", "movement-only obstacle", "stopped obstacle"]) {
    test(phase + " rejects queued input after a " + interruption + " and allows a fresh trip", async (t) => {
      const f = await passenger(t, phase), p = f.player;
      const scripts = t.mock.method(p.getPacketSender(), "sendClientScript");
      await f.connection.dispatch([click]);
      if (interruption === "stopped force") force(p).stop();
      else {
        const task = runner.run({ player: p }, [{ wait: 10 }], { busyVarbit: false });
        if (interruption === "stopped obstacle") task.stop();
        assert.equal(p.getMovementQueue().isMovementBlocked(), interruption === "movement-only obstacle");
      }
      f.connection.processTurnPackets();
      assert.ok(!scripts.mock.calls.some((call) => call.arguments[0] === 2158));
      assert.equal(p.getDialogueManager().isAwaitingAnswer(), false);
      assert.equal(p.getInventory().getAmount(COINS), 1000);
      h.ticks(f, 12);
      await open(f);
      await f.connection.dispatch([KHAZARD]);
      h.tick(f);
      await acceptFare(f);
      assert.equal(p.getInventory().getAmount(COINS), 600);
    });
  }

  for (const cover of ["same tile", "away", "force", "death", "logout", "teleport", "bank", "creation", "submodal", "replacement", "statement"]) {
    test(phase + " ignores the old selection after " + cover, async (t) => {
      const f = await passenger(t, phase), p = f.player, out = p.getPacketSender();
      let target;
      switch (cover) {
        case "same tile": p.moveTo(p.getLocation().clone()); break;
        case "away": p.moveTo(new h.core.Location(2954, 3155, 0)); break;
        case "force": force(p); break;
        case "death": p.setHitpoints(0); p.appendDeath(); break;
        case "logout": h.PM.emitPlayerLogout({ player: p, username: p.getUsername() }); break;
        case "teleport": h.core.TeleportHandler.teleport(p, new h.core.Location(3200, 3200, 0), h.core.TeleportType.ANCIENT, false); break;
        case "bank": p.getBank().open(); target = MAIN; break;
        case "creation": out.sendCreationMenu(new CreationMenu("Make?", [995], { execute() {} })); target = CHAT; break;
        case "submodal": target = (161 << 16) | 75; out.sendSubInterface(target, 94, 3); break;
        case "replacement":
          target = phase === "map" ? MAIN : CHAT;
          if (phase === "map") out.sendInterface(72);
          else out.sendChatboxInterface(219);
          break;
        case "statement": h.core.StatementDialogue.send(p, "Another conversation."); target = CHAT; break;
      }
      const mount = out.getSubInterfaceAt(target);
      if (target) assert.ok(mount);
      await f.connection.dispatch([click]);
      // Deliver while the original choice is still pending, before its cleanup task runs.
      if (cover === "replacement") f.connection.processTurnPackets();
      h.tick(f);
      assert.equal(p.getInventory().getAmount(COINS), 1000);
      assert.equal(p.getDialogueManager().isAwaitingAnswer(), false);
      if (target) assert.equal(out.getSubInterfaceAt(target), mount);
      if (cover === "creation") assert.ok(p.getCreationMenu());
    });
  }

  for (const held of [false, true]) for (const amount of [false, true]) {
    test(phase + " yields to " + (held ? "held " : "same-turn ") + (amount ? "amount" : "text"), async (t) => {
      const f = await passenger(t, phase), p = f.player, out = p.getPacketSender();
      const replies = [], action = { execute(...args) { replies.push(args); } };
      if (amount) {
        p.setEnteredAmountAction(action);
        out.sendEnterAmountPrompt("How many?");
      } else {
        p.setEnteredSyntaxAction(action);
        out.sendEnterInputPrompt("Name?");
      }
      if (held) h.tick(f);
      await f.connection.dispatch([amount ? { type: "dialogue_amount", amount: 4 } : { type: "dialogue_input", value: "oak" }, click]);
      f.connection.processTurnPackets(); // Answer and stale click before another guard tick.
      assert.equal(replies.length, 1);
      assert.ok(replies[0].includes(amount ? 4 : "oak"));
      assert.equal(p.getDialogueManager().isAwaitingAnswer(), false);
      assert.equal(p.getInventory().getAmount(COINS), 1000);
      await open(f);
      await f.connection.dispatch([KHAZARD]);
      h.tick(f);
      await acceptFare(f);
      assert.equal(p.getInventory().getAmount(COINS), 600);
    });
  }

  test(phase + " survives Inventory with coins in slot zero", async (t) => {
    const f = await passenger(t, phase);
    await f.connection.dispatch([inventory]);
    h.tick(f);
    assert.equal(f.player.getInventory().get(0).getId(), COINS);
    if (phase === "map") { await f.connection.dispatch([KHAZARD]); h.tick(f); }
    await acceptFare(f);
    assert.equal(f.player.getInventory().getAmount(COINS), 600);
  });
}

const deck = () => new h.core.Location(2674, 3141, 1);
for (const menu of ["Amulet of glory", "creation menu", "dialogue"]) {
  test("paid charter lands after opening the " + menu, async (t) => {
    const f = await passenger(t, "paid"), p = f.player, out = p.getPacketSender();
    if (menu === "Amulet of glory") {
      p.getInventory().adds(1712, 1);
      await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: 1, itemId: 1712, option: "Rub", optionIndex: 4 }]);
      f.connection.processTurnPackets();
      assert.match(h.MultiChatboxPrompt.getPending(p)?.title, /teleport/i);
    } else if (menu === "creation menu") {
      out.sendCreationMenu(new CreationMenu("Make?", [995], { execute() {} }));
      assert.ok(p.getCreationMenu());
    } else {
      p.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder()
        .add(new h.core.OptionDialogue(0, { executeOption() {} }, "Yes.", "No.")));
      assert.ok(p.getDialogueManager().isAwaitingAnswer());
    }
    h.ticks(f, 8);
    assert.equal(p.getInventory().getAmount(COINS), 600);
    const tile = p.getLocation();
    assert.deepEqual([tile.getX(), tile.getY(), tile.getZ()], [2674, 3141, 1]);
    assert.equal(out.getVarbit(12393), 0);
    assert.equal(out.getSubInterfaceAt(FADE), undefined);
    assert.equal(p.getMovementQueue().isMovementBlocked(), false);
  });
}

for (const cover of ["force", "displaced", "bank", "modal", "busy", "movement", "window", "fade out", "fade in", "logout"]) {
  test("paid charter respects " + cover, async (t) => {
    const f = await passenger(t, "paid"), p = f.player, out = p.getPacketSender();
    h.tick(f);
    assert.equal(out.getVarbit(12393), 1);
    let target;
    switch (cover) {
      case "force": force(p); break;
      case "displaced": p.setLocation(new h.core.Location(2954, 3155, 0)); break;
      case "bank": p.getBank(0).open(); target = MAIN; break;
      case "modal": out.setBusyModal(true); break;
      case "busy": out.sendVarbit(12393, 1); break;
      case "movement": p.getMovementQueue().setBlockMovement(true); break;
      case "window": out.sendInterface(94); target = MAIN; break;
      case "fade in": h.ticks(f, 3); // fall through
      case "fade out": out.sendSubInterface(FADE, 174, 1); target = FADE; break;
      case "logout": p.onLogout(); assert.ok(p.getLocation().equals(deck())); return;
    }
    const mount = out.getSubInterfaceAt(target), writes = out.getBusyWrites();
    if (target) assert.ok(mount);
    h.ticks(f, 8);
    if (target) assert.equal(out.getSubInterfaceAt(target), mount);
    if (["bank", "modal", "busy"].includes(cover)) {
      assert.equal(out.getBusyWrites(), writes);
      assert.equal(out.getVarbit(12393), 1);
    }
    if (cover === "movement") assert.ok(p.getMovementQueue().isMovementBlocked());
    if (cover === "force" || cover === "displaced") {
      assert.equal(p.getLocation().getZ(), 0);
      assert.equal(out.getVarbit(12393), 0);
      assert.equal(out.getSubInterfaceAt(FADE), undefined);
    } else assert.ok(p.getLocation().equals(deck()));
    assert.equal(p.getInventory().getAmount(COINS), 600);
  });
}

for (const type of ["ANCIENT", "LUNAR", "ARCEUUS", "LEVER", "LADDER_UP", "PURO_PURO"]) {
  test("paid charter yields to " + type + " and settles busy", async (t) => {
    const f = await passenger(t, "paid"), p = f.player, out = p.getPacketSender();
    h.tick(f);
    const to = new h.core.Location(3200, 3200, 0);
    assert.equal(out.getVarbit(12393), 1);
    h.core.TeleportHandler.teleport(p, to, h.core.TeleportType[type], false);
    for (let i = 0; i < 15 && p.isTeleportingReturn(); i++) {
      assert.equal(out.getVarbit(12393), 1);
      assert.ok(p.getMovementQueue().isMovementBlocked());
      h.tick(f);
      assert.ok(!p.getLocation().equals(deck()));
    }
    h.ticks(f, 3);
    assert.ok(p.getLocation().equals(to));
    assert.equal(out.getVarbit(12393), 0);
    assert.equal(p.getMovementQueue().isMovementBlocked(), false);
  });
}

const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
for (const arrival of [false, true]) for (const foreign of [false, true]) {
  const timing = arrival ? "on Ancient arrival" : "at +3";
  test("charter busy waits for a movement-only obstacle " + timing + (foreign ? " with a later writer" : ""), async (t) => {
    const f = await passenger(t, "paid"), p = f.player, out = p.getPacketSender();
    h.ticks(f, arrival ? 1 : 3);
    const start = () => runner.run({ player: p }, [{ wait: 10 }], { busyVarbit: false });
    if (arrival) h.core.TeleportHandler.teleport(p, new h.core.Location(3200, 3200, 0), h.core.TeleportType.ANCIENT, false, start);
    else start();
    const writes = out.getBusyWrites();
    h.ticks(f, 8);
    assert.ok(runner.isBusy(p));
    assert.ok(p.getMovementQueue().isMovementBlocked());
    assert.equal(out.getVarbit(12393), 1);
    assert.equal(out.getBusyWrites(), writes);
    if (foreign) out.sendVarbit(12393, 1);
    h.ticks(f, 12);
    assert.ok(!runner.isBusy(p));
    assert.ok(!p.getMovementQueue().isMovementBlocked());
    assert.equal(out.getVarbit(12393), foreign ? 1 : 0);
    assert.equal(out.getBusyWrites(), writes + 1);
  });
}

const crewContinue = { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 };

async function refused(t, cargo = "ahoy_bedsheetgreen") {
  const f = h.actor(t, { at: [2954, 3154, 0], done: [] });
  const npc = h.spawn(f, 1331, [2955, 3154, 0]);
  npc.getMovementQueue().setBlockMovement(true);
  f.player.getInventory().adds(COINS, 1000);
  f.player.getInventory().adds(h.core.CacheDefinitions.getObjId(cargo), 1);
  h.ticks(f, 3);
  const clickType = npc.getCurrentDefinition(f.player).getActions().indexOf("Charter") + 1;
  await h.talk(f, npc, clickType);
  assert.match(h.shown(f)?.text, /slime|laundry|rum/i);
  return f;
}

for (const cargo of ["ahoy_bedsheetgreen", "ahoy_bedsheet", "karamja_rum"]) {
  test("queued " + cargo + " refusal cannot advance a replacement Talk-to", async (t) => {
    const f = await refused(t, cargo);
    const { player, connection } = f;
    await connection.dispatch([{ ...crewContinue }]);
    const held = connection.turnPackets.splice(0);
    assert.equal(held.length, 1);
    await connection.dispatch([{ type: "npc_option", index: f.npcs[0].getIndex(), clickType: 1 }]);
    for (let i = 0; i < 8 && !/Can I help/.test(h.shown(f)?.text); i++) h.tick(f);
    assert.match(h.shown(f)?.text, /Can I help/);
    connection.turnPackets.push(...held);
    h.tick(f);
    assert.match(h.shown(f)?.text, /Can I help/);
    await h.continueLine(f);
    assert.ok(h.MultiChatboxPrompt.getPending(player));
    await h.choose(f, "Yes, I would like to charter a ship.");
    assert.match(h.shown(f)?.text, /charter a ship/);
  });
}

for (const interruption of ["force", "block", "prompt", "move", "death", "logout", "leaving", "bank", "creation"]) {
  test("crew refusal expires after " + interruption + " before the next tick", async (t) => {
    const f = await refused(t), { player, connection } = f;
    const sender = player.getPacketSender();
    let target;
    if (interruption === "force") force(player).stop();
    if (interruption === "death") { player.setHitpoints(0); player.appendDeath(); }
    if (interruption === "logout") h.PM.emitPlayerLogout({ player, username: player.getUsername() });
    if (interruption === "leaving") player.requestLogout();
    if (interruption === "bank") { player.getBank().open(); target = MAIN; }
    if (interruption === "creation") {
      sender.sendCreationMenu(new CreationMenu("Make?", [995], { execute() {} }));
      target = CHAT;
    }
    const mount = target && sender.getSubInterfaceAt(target);
    if (target) assert.ok(mount);
    if (interruption === "block") {
      player.getMovementQueue().setBlockMovement(true);
      player.getMovementQueue().setBlockMovement(false);
    }
    if (interruption === "move") player.moveTo(player.getLocation().clone());
    let answer;
    if (interruption === "prompt") {
      player.setEnteredSyntaxAction({ execute(value) { answer = value; } });
      player.getPacketSender().sendEnterInputPrompt("Name?");
      await connection.dispatch([{ type: "dialogue_input", value: "oak" }]);
    }
    await connection.dispatch([{ ...crewContinue }]);
    connection.processTurnPackets();
    if (interruption === "prompt") assert.equal(answer, "oak");
    if (target) assert.equal(sender.getSubInterfaceAt(target), mount);
    assert.equal(h.shown(f), null);
    assert.equal(player.getInventory().getAmount(COINS), 1000);
  });
}

test("a queued player reply stays with the bedsheet refusal through Music and Inventory clicks", async t => {
  const f = await refused(t), { connection, player } = f;
  const inputs = [];
  const emit = h.PM.emitCustomEvent.bind(h.PM);
  t.mock.method(h.PM, "emitCustomEvent", (name, event) => {
    const result = emit(name, event);
    if (name === "player:input" && event.player === player) inputs.push(event);
    return result;
  });
  const music = { ...inventory, groupId: 239, childId: 15, widgetId: (239 << 16) | 15, itemId: -1 };
  await connection.dispatch([music, { ...inventory }]);
  h.tick(f);
  assert.deepEqual(inputs.map(input => input.handled), [false, false]);
  assert.equal(player.getInventory().get(0).getId(), COINS);
  assert.match(h.shown(f)?.text, /slime/);
  await h.continueLine(f);
  assert.equal(player.getPacketSender().getChatboxGroupId(), 217);
  await connection.dispatch([{ ...crewContinue, widgetId: (217 << 16) | 5 }]);
  const held = connection.turnPackets.splice(0);
  assert.equal(held.length, 1);
  await h.continueLine(f);
  assert.match(h.shown(f)?.text, /whoever/);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  const request = { player, npcId: 1331, steps: [{ player: "Another conversation." }] };
  h.PM.emitCustomEvent("npc-dialogue:start", request);
  connection.turnPackets.push(...held);
  connection.processTurnPackets();
  assert.match(h.shown(f)?.text, /Another conversation/);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
});

test("a same-port Charter-to question survives a stale Continue and accepts its own menu choice", async t => {
  const f = h.actor(t, { at: [2954, 3154, 0], done: [] });
  const npc = h.spawn(f, 1331, [2955, 3154, 0]);
  npc.getMovementQueue().setBlockMovement(true);
  h.ticks(f, 3);
  const { player, connection } = f;
  const charter = require("../plugins/world/CharterShips.plugin")._test;
  const id = charter.portAt(player.getLocation()).id;
  player.setAttribute(charter.PREVIOUS_DESTINATION_ATTRIBUTE, id);
  player.getPacketSender().sendVarbit(h.core.CacheDefinitions.getVarbitId("chartering_previous_destination"), id);
  const clickType = npc.getCurrentDefinition(player).getActions().findIndex(a => a?.startsWith("Charter-to")) + 1;
  assert.ok(clickType > 0);
  await connection.dispatch([{ ...crewContinue }]);
  const held = connection.turnPackets.splice(0);
  await h.talk(f, npc, clickType);
  assert.match(h.shown(f)?.text, /already at/);
  connection.turnPackets.push(...held);
  connection.processTurnPackets();
  assert.match(h.shown(f)?.text, /already at/);
  await h.continueLine(f);
  await h.choose(f, "Yes, choose a new destination.");
  h.ticks(f, 2);
  assert.equal(player.getInterfaceId(), 72);
});

// An ordinary window leaves the chatbox up, so the crew's talk goes on beside it or after it. These are the client's own
// bytes: IF_BUTTON1/2 with no slot, IF_CLOSE and RESUME_PAUSEBUTTON with no child.
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const button = (groupId, childId, opcode = 23, slot) => {
  const frame = Buffer.alloc(9, 0xff);
  frame[0] = opcode;
  frame.writeInt32BE((groupId << 16) | childId, 1);
  if (slot !== undefined) frame.writeInt16BE(slot, 5);
  const [packet] = decodeClientPackets(frame);
  assert.deepEqual([packet.groupId, packet.childId, packet.slot], [groupId, childId, slot]);
  return packet;
};
const escape = () => decodeClientPackets(Buffer.from([55]))[0];
const resume = (f, child = 0xffff) => {
  const group = f.player.getPacketSender().getChatboxGroupId();
  const frame = Buffer.alloc(7);
  frame.set([62, child >> 8, (child + 128) & 255]);
  frame.writeInt32BE((group << 16) | (group === 219 ? 1 : 5), 3);
  return decodeClientPackets(frame)[0];
};
for (const [name, opened, clicks] of [
  ["All Settings", 134, () => [button(116, 32)]],
  ["equipment stats", 84, () => [button(387, 1)]],
  ["items kept on death", 4, () => [button(387, 5)]],
  ["the XP drops setup", 137, () => {
    const orb = h.core.CacheDefinitions.getComponentId("orbs:xp_drops");
    return [button(orb >>> 16, orb & 0xffff, 25)];
  }],
]) {
  const open = async (f) => {
    await f.connection.dispatch(clicks());
    h.tick(f);
    assert.equal(f.player.getInterfaceId(), opened);
  };
  for (let line = 0; line < 3; line++) {
    test(name + " opened on line " + (line + 1) + " of a refusal leaves the rest to read", async (t) => {
      const f = await refused(t);
      for (const [i, text] of [/slime/, /honesty/, /not coming/].entries()) {
        if (i === line) await open(f);
        h.tick(f);
        assert.match(h.shown(f)?.text, text);
        await f.connection.dispatch([resume(f)]);
        h.tick(f);
      }
      assert.equal(h.shown(f), null);
      assert.equal(f.player.getInventory().getAmount(COINS), 1000);
    });
  }
  for (const at of ["line", "menu"]) {
    test(name + " opened on the same-port " + at + " still leaves the map to choose from", async (t) => {
      const f = h.actor(t, { at: [2954, 3154, 0], done: [] }), { player, connection } = f;
      const npc = h.spawn(f, 1331, [2955, 3154, 0]);
      npc.getMovementQueue().setBlockMovement(true);
      h.ticks(f, 3);
      const charter = require("../plugins/world/CharterShips.plugin")._test, id = charter.portAt(player.getLocation()).id;
      player.setAttribute(charter.PREVIOUS_DESTINATION_ATTRIBUTE, id);
      player.getPacketSender().sendVarbit(h.core.CacheDefinitions.getVarbitId("chartering_previous_destination"), id);
      await h.talk(f, npc, npc.getCurrentDefinition(player).getActions().findIndex((a) => a?.startsWith("Charter-to")) + 1);
      if (at === "line") await open(f);
      h.tick(f);
      assert.match(h.shown(f)?.text, /already at/);
      await connection.dispatch([resume(f)]);
      h.tick(f);
      if (at === "menu") await open(f);
      h.tick(f);
      assert.match(h.shown(f)?.text, /choose a new destination/);
      await connection.dispatch([resume(f, 1)]);
      h.ticks(f, 3);
      assert.equal(player.getInterfaceId(), 72);
    });
  }
  test(name + " looked at after the last reply does not stop the map", async (t) => {
    const f = h.actor(t, { at: [2954, 3154, 0], done: [] });
    const npc = h.spawn(f, 1331, [2955, 3154, 0]);
    npc.getMovementQueue().setBlockMovement(true);
    h.ticks(f, 3);
    await h.talk(f, npc);
    await h.continueLine(f);
    await h.choose(f, "Yes, I would like to charter a ship.");
    await h.continueLine(f);
    assert.match(h.shown(f)?.text, /Where would you like to go/);
    await f.connection.dispatch([resume(f), ...clicks(), escape()]);
    h.ticks(f, 3);
    assert.equal(f.player.getInterfaceId(), 72);
  });
}

// cb49e38e t23102 and 557a43e9 t517. Both are marker clicks. The list
// uses the same fare path, with a different slot for the same destination.
for (const [destination, at, npcId, slot, price] of [
  ["Brimhaven", [2673, 3147, 0], 1330, 3, "400"],
  ["Deepfin Point", [3064, 3001, 0], 1332, 45, "2,800"],
]) {
  test("short of coins for " + destination + " on the map and list", async t => {
    const f = h.actor(t, { at, done: [] });
    const { player, connection } = f;
    h.spawn(f, npcId, [at[0] + 1, at[1], 0]).getMovementQueue().setBlockMovement(true);
    player.getInventory().adds(COINS, 399);
    h.ticks(f, 3);
    const sender = player.getPacketSender();
    sender.sendVarbit(h.core.CacheDefinitions.getVarbitId("deepfin_point_visited"), 1);
    await open(f);
    const session = player.getSession(), send = session.sendClientPacket.bind(session);
    const frames = [];
    t.mock.method(session, "sendClientPacket", (packet, ...args) => {
      frames.push(packet);
      return send(packet, ...args);
    });
    const list = h.core.CacheDefinitions.getComponentId("chartering_menu_side:list_content");
    const prompt = encodeRunClientScript(58, ["You need " + price + " coins to sail to " + destination + ".", "Choose again.|Cancel."]);
    for (const [click, answer] of [
      [{ ...KHAZARD, slot }, 1],
      [{ ...KHAZARD, widgetId: list, groupId: list >>> 16, childId: list & 0xffff, slot: slot - 1 }, 2],
    ]) {
      frames.length = 0;
      await connection.dispatch([click]);
      h.tick(f);
      const restore = frames.findIndex(frame => frame.equals(encodeRunClientScript(2158)));
      assert.ok(restore >= 0);
      assert.ok(frames.findIndex(frame => frame.equals(prompt)) > restore, "exact question and options after chat restore");
      assert.equal(sender.getChatboxGroupId(), 219);
      await connection.dispatch([{ ...YES, childIndex: answer }]);
      h.tick(f);
      assert.equal(player.getInterfaceId(), answer === 1 ? 72 : -1);
      assert.equal(player.getInventory().getAmount(COINS), 399);
      assert.ok(!frames.some(frame => frame.equals(encodePlayJingle(171, 4500))));
    }
  });
}

// Every recorded close of the map restores chat once, after both windows: the close button (cb49e38e t5384, 6b0f087d t310)
// Charter again, before the map opens anew (82b648e3 t322), and a marker (cb49e38e t23102). Walking off, Talk-to and
// another window are inferred from those.
const npcOption = (npc, name, player) => {
  const index = npc.getIndex(), option = npc.getCurrentDefinition(player).getActions().indexOf(name) + 1;
  const low = index & 255, high = index >> 8, add = (low + 128) & 255;
  const bytes = { 1: [76, 0, high, add], 3: [34, add, high, 0], 4: [70, 0, low, high] }[option];
  const [packet] = decodeClientPackets(Buffer.from(bytes));
  assert.deepEqual([packet.type, packet.index, packet.clickType], ["npc_option", index, option]);
  return packet;
};
const walk = (x, y) => decodeClientPackets(Buffer.from([16, y >> 8, (y + 128) & 255, 0, x >> 8, (x + 128) & 255, 128, 0]))[0];
const { encodeWidgetOpenSub, encodeWidgetCloseSub } = require("../dist/net/protocol/ClientProtocol");
const SIDE = (161 << 16) | 74;
const RESTORED = ["close 72", "close 885", "2158"], REOPENED = ["917", "open 72", "open 885"];

/** The map's own frames from here on, in the order the client gets them. */
function mapFrames(t, f) {
  const names = [
    ["close 72", encodeWidgetCloseSub(MAIN)], ["close 885", encodeWidgetCloseSub(SIDE)], ["2158", encodeRunClientScript(2158)],
    ["917", encodeRunClientScript(917, [-1, -1])], ["open 72", encodeWidgetOpenSub(MAIN, 72, 0)], ["open 885", encodeWidgetOpenSub(SIDE, 885, 3)],
  ];
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session), frames = [];
  t.mock.method(session, "sendClientPacket", (packet, ...args) => {
    const name = names.find(([, frame]) => frame.equals(packet))?.[0];
    if (name) frames.push(name);
    return send(packet, ...args);
  });
  return frames;
}

for (const [name, click, expected] of [
  ["the close button", () => escape(), RESTORED],
  ["Charter again", (f) => npcOption(f.npcs[0], "Charter", f.player), [...RESTORED, ...REOPENED]],
  ["walking off", () => walk(2953, 3154), RESTORED],
  ["Talk-to", (f) => npcOption(f.npcs[0], "Talk-to", f.player), RESTORED],
  ["a marker", () => button(72, 3, 23, 11), RESTORED],
  ["All Settings", () => button(116, 32), RESTORED],
]) {
  test("closing the charter map with " + name + " restores chat once", async (t) => {
    const f = await passenger(t, "map");
    const frames = mapFrames(t, f);
    await f.connection.dispatch([click(f)]);
    h.ticks(f, 4);
    assert.deepEqual(frames, expected);
    if (name === "Talk-to") assert.match(h.shown(f)?.text, /Can I help/);
  });
}

test("an amount prompt over the charter map closes it without restoring chat", async (t) => {
  const f = await passenger(t, "map"), { player } = f;
  const frames = mapFrames(t, f);
  player.setEnteredAmountAction({ execute() {} });
  player.getPacketSender().sendEnterAmountPrompt("How many?");
  await f.connection.dispatch([button(116, 32)]);
  h.ticks(f, 4);
  assert.deepEqual(frames, ["close 72", "close 885"]);
  assert.ok(player.getPacketSender().hasInputPrompt());
});
