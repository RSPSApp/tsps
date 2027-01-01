const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const Common = require("../plugins/world/ferries/Common.Ferries");

h.tick = h.worldTick;
before(() => h.setup([[2679, 3275], [2775, 3233], [3222, 3218]], { definitions: true }));
after(() => h.teardown());

const where = ({ player }) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const away = () => new h.core.Location(3222, 3218, 0);

const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");

const { Server } = require("../dist/Server");
const { GameConstants } = require("../dist/game/GameConstants");

async function stopCalledOff() {
  const saves = GameConstants.PLAYER_PERSISTENCE, { refusedAtShutdown } = saves, { error } = console;
  let refused = 0;
  saves.refusedAtShutdown = () => { refused++; return Promise.reject(new Error("write failed")); };
  console.error = (...args) => { if (!String(args[0]).startsWith("[shutdown] Persistence failed")) error(...args); };
  try {
    await Server.gracefulShutdown("test");
  } finally {
    saves.refusedAtShutdown = refusedAtShutdown;
    console.error = error;
  }
  assert.deepEqual([refused, Server.isShuttingDown()], [1, false]);
}

function traveller(t, at) {
  const f = h.actor(t, { at, done: [] });
  h.ticks(f, 2);
  return f;
}

const { CreationMenu } = require("../dist/game/model/menu/CreationMenu");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const COINS = 995, RING = 6465, CHATBOX = (162 << 16) | 568;
const DEST = [2775, 3233, 1];
const widget = (groupId, childId) => ({ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, slot: 0 });
const coins = f => f.player.getInventory().getAmount(COINS);
const choice = "I'd like to go to Brimhaven.";
async function send(f, ...packets) {
  await f.connection.dispatch(packets);
  f.connection.processTurnPackets();
}

async function menu(f) {
  for (let i = 0; i < 12 && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.who, "menu");
}

async function begin(f) {
  await h.talk(f, f.npc);
  await menu(f);
}

async function passenger(t, stage, distance = 1) {
  const f = traveller(t, [2679 + distance, 3275, 0]);
  f.player.getInventory().adds(COINS, 100);
  f.player.getEquipment().setItem(h.core.Equipment.RING_SLOT, new h.core.Item(RING, 1));
  f.npc = h.spawn(f, 3650, [2679, 3275, 0]);
  f.npc.getMovementQueue().setBlockMovement(true);
  await begin(f);
  if (stage === "charm") {
    await h.choose(f, "[Charm] Or I could pay you nothing at all...");
    await menu(f);
  }
  if (stage === "paid") await h.choose(f, choice);
  assert.ok(h.shown(f));
  return f;
}

function answer(f) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  const options = MultiChatboxPrompt.getPending(f.player)?.options;
  if (!options) return { type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 };
  const index = options.findIndex(s => s.includes("Brimhaven"));
  assert.ok(index >= 0);
  return { type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 };
}

async function board(f) {
  await h.choose(f, choice);
  for (let i = 0; i < 8 && h.shown(f); i++) await h.continueLine(f);
  h.ticks(f, 9);
  assert.deepEqual(where(f), DEST);
  assert.equal(coins(f), 70);
}

async function stale(f, packet) {
  await send(f, packet);
  h.ticks(f, 2);
  assert.equal(Common.travelling(f.player), false);
  assert.notDeepEqual(where(f), DEST);
  assert.equal(coins(f), 100);
  assert.equal(h.shown(f), null);
}

const exits = {
  move: f => send(f, { type: "move", worldX: 2681, worldY: 3275, modifierFlags: 0 }),
  escape: f => send(f, { type: "interface_close" }),
  step: f => f.player.getLocation().setX(2681),
  same: f => f.player.moveTo(f.player.getLocation().clone()),
  forced(f) {
    const { TaskManager, ForceMovementTask, ForceMovement, Location } = h.core;
    TaskManager.submit(new ForceMovementTask(f.player, 4, new ForceMovement(f.player.getLocation().clone(), new Location(1, 0, 0), 0, 30, 0, -1)));
  },
  obstacle: f => runner.run({ player: f.player }, [{ wait: 10 }], { busyVarbit: false }),
  death(f) { f.player.setHitpoints(0); f.player.appendDeath(); },
  logout: f => f.player.onLogout(),
  prayer: f => send(f, widget(541, 9)),
  quick(f) {
    const orb = h.core.CacheDefinitions.getComponentId("orbs:prayerbutton");
    return send(f, widget(orb >>> 16, orb & 65535));
  },
  emote: f => send(f, { type: "emote", emoteId: 1 }),
  shutdown: stopCalledOff,
};

for (const stage of ["fare", "paid", "charm"]) {
  for (const [name, interrupt] of Object.entries(exits)) {
    test(stage + " ends on " + name, async t => {
      const f = await passenger(t, stage), packet = answer(f);
      await interrupt(f);
      await stale(f, packet);
      if (name === "obstacle") assert.ok(runner.isBusy(f.player));
      if (name === "shutdown") { await begin(f); await board(f); }
    });
  }
  test(stage + " ends on every teleport", async t => {
    for (const type of Object.values(h.core.TeleportType)) {
      const f = await passenger(t, stage), packet = answer(f);
      h.core.TeleportHandler.teleport(f.player, away(), type, false);
      await stale(f, packet);
      h.ticks(f, 14);
      assert.deepEqual(where(f), [3222, 3218, 0]);
    }
  });

  for (const kind of ["bank", "modal", "creation", "logical", "amount", "input", "instant amount", "instant input"]) {
    test(stage + " yields to " + kind, async t => {
      const f = await passenger(t, stage), packet = answer(f), p = f.player, out = p.getPacketSender();
      const answers = [], action = { execute: value => answers.push(value) };
      let reply;
      if (kind === "bank") p.getBank(0).open();
      else if (kind === "modal") out.mountSubInterface((161 << 16) | 20, 392, 3);
      else if (kind === "logical") { p.setPlayerBot(true); out.sendInterface(392); p.setInterfaceId(-1); }
      else if (kind === "creation") out.sendCreationMenu(new CreationMenu("Make", [1755], { execute: (id, n) => answers.push(n) }));
      else if (kind.endsWith("amount")) {
        p.setEnteredAmountAction(action);
        out.sendEnterAmountPrompt("Amount");
        reply = { type: "dialogue_amount", amount: 7 };
      } else {
        p.setEnteredSyntaxAction(action);
        out.sendEnterInputPrompt("Name");
        reply = { type: "dialogue_input", value: "Hans" };
      }
      if (reply) {
        if (!kind.startsWith("instant")) h.tick(f);
        await send(f, reply);
        assert.deepEqual(answers, [reply.amount ?? reply.value]);
      }
      await stale(f, packet);
      if (kind === "bank") assert.equal(p.getInterfaceId(), 12);
      if (kind === "modal") assert.equal(out.getSubInterfaceAt((161 << 16) | 20)?.groupId, 392);
      if (kind === "creation") {
        assert.equal(out.getSubInterfaceAt(CHATBOX)?.groupId, 270);
        await send(f, { type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 2 });
        assert.deepEqual(answers, [2]);
      }
      if (reply) { await begin(f); await board(f); }
    });
  }
}

test("same-group replacement survives an old menu selection", async t => {
  const f = await passenger(t, "charm"), out = f.player.getPacketSender();
  const owner = {};
  out.withChatboxOwner(owner, () => out.sendChatboxInterface(219, true));
  MultiChatboxPrompt.handleInterfaceActionClick({ player: f.player, groupId: 219, slot: 1 });
  assert.ok(out.getChatboxOwner() === owner);
  assert.equal(Common.travelling(f.player), false);
  assert.equal(coins(f), 100);
});

test("Music and Inventory clicks stay unhandled during a ferry fare", async t => {
  const f = await passenger(t, "fare");
  const events = t.mock.method(h.PM, "emitCustomEvent");
  await send(f, widget(239, 15), widget(161, 62));
  const inputs = events.mock.calls.filter(c => c.arguments[0] === "player:input");
  assert.deepEqual(inputs.map(c => c.arguments[1].handled), [false, false]);
});

test("occupied Inventory preserves the fare from two, three and five tiles away", async t => {
  for (const distance of [2, 3, 5]) {
    const f = await passenger(t, "fare", distance);
    assert.equal(f.player.getInventory().get(0).getId(), COINS);
    await send(f, widget(161, 62));
    h.tick(f);
    assert.equal(h.shown(f)?.who, "menu");
    await board(f);
  }
});

test("ferry dispatch preserves the queued step before boarding", async t => {
  const f = traveller(t, [2680, 3275, 0]);
  const { player } = f, npc = h.spawn(f, 3650, [2679, 3275, 0]);
  await send(f, { type: "move", worldX: 2683, worldY: 3275, modifierFlags: 0 });
  const queue = player.getMovementQueue(), steps = queue.pointsReturn();
  assert.equal(steps.length, 1);
  h.PM.emitNpcInteraction({
    player, npc, definition: npc.getCurrentDefinition(player), npcId: npc.getContentId(player), clickType: 1, handled: false,
  });
  assert.equal(h.shown(f)?.who, "Captain Barnaby");
  assert.deepEqual(queue.pointsReturn(), steps);
});

test("a new Talk-to takes over a box or a queued walk", async t => {
  for (const mode of ["box", "walk"]) {
    const f = await passenger(t, "fare");
    if (mode === "box") h.core.StatementDialogue.send(f.player, "Other");
    else await send(f, { type: "move", worldX: 2683, worldY: 3275, modifierFlags: 0 });
    await begin(f);
    await board(f);
  }
});

test("two passengers hold independent destination menus", async t => {
  const first = await passenger(t, "charm"), second = await passenger(t, "fare");
  const reply = answer(first);
  first.player.moveTo(first.player.getLocation().clone());
  await stale(first, reply);
  await board(second);
});

function restartTalk(f) {
  const { player, npc } = f;
  h.PM.emitNpcInteraction({
    player, npc, definition: npc.getCurrentDefinition(player), npcId: npc.getContentId(player), clickType: 1, handled: false,
  });
  assert.equal(h.shown(f)?.who, "Captain Barnaby");
}

test("queued ferry Continue cannot advance a fresh greeting", async t => {
  const f = await passenger(t, "fare");
  restartTalk(f);
  const out = f.player.getPacketSender();
  await f.connection.dispatch([answer(f)]);
  restartTalk(f);
  const fresh = out.getSubInterfaceAt(CHATBOX);
  f.connection.processTurnPackets();
  h.tick(f);
  assert.ok(out.getSubInterfaceAt(CHATBOX) === fresh);
  await menu(f);
  await board(f);
});

test("batched ferry Continue cannot answer a menu that has not opened yet", async t => {
  const f = await passenger(t, "fare");
  const pick = answer(f);
  restartTalk(f);
  await send(f, answer(f), pick);
  h.tick(f);
  assert.equal(h.shown(f)?.who, "menu");
  await board(f);
});

test("queued ferry Continue leaves another speaker's replacement line alone", async t => {
  const f = await passenger(t, "fare");
  restartTalk(f);
  const out = f.player.getPacketSender();
  await f.connection.dispatch([answer(f)]);
  const chain = new h.core.DialogueChainBuilder().add(new h.core.NpcDialogue(0, 7968, "Replacement", "Colin"));
  f.player.getDialogueManager().startDialogues(chain, {});
  const fresh = out.getSubInterfaceAt(CHATBOX);
  f.connection.processTurnPackets();
  assert.ok(out.getSubInterfaceAt(CHATBOX) === fresh);
});

test("ferry choice expires when forced movement is cancelled in the same turn", async t => {
  const f = await passenger(t, "fare"), packet = answer(f);
  const { TaskManager, ForceMovementTask, ForceMovement, Location } = h.core;
  const task = new ForceMovementTask(f.player, 4,
    new ForceMovement(f.player.getLocation().clone(), new Location(1, 0, 0), 0, 30, 0, -1));
  TaskManager.submit(task);
  task.stop();
  assert.equal(f.player.getForceMovement(), null);
  await stale(f, packet);
});

test("ferry choice expires when logout is queued before the world removes the player", async t => {
  const f = await passenger(t, "fare"), packet = answer(f);
  f.player.requestLogout();
  assert.ok(f.player.isLeavingWorld());
  await send(f, packet);
  assert.equal(h.shown(f), null);
  h.core.World.process();
  assert.equal(f.player.isRegistered(), false);
  assert.equal(coins(f), 100);
});

test("ferry choice yields to View equipment stats and leaves its modal open", async t => {
  const f = await passenger(t, "fare"), packet = answer(f);
  await send(f, widget(387, 1), packet);
  h.tick(f);
  assert.equal(f.player.getInterfaceId(), 84);
  assert.equal(h.shown(f), null);
  assert.equal(coins(f), 100);
});

test("ferry choice expires on an interface stop before the next tick", async t => {
  const f = await passenger(t, "fare"), packet = answer(f);
  f.player.stopAction();
  await stale(f, packet);
});

for (const type of ["dialogue_continue", "widget_action"]) {
  for (const shared of [true, false]) {
    test("queued ferry " + type + " dispatch to " + (shared ? "MultiChatboxPrompt" : "OptionDialogue"), async t => {
      const f = await passenger(t, "fare"), { player } = f, out = player.getPacketSender();
      const pick = type === "dialogue_continue"
        ? { type, widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 }
        : { ...widget(219, 1), slot: 1 };
      const original = out.getSubInterfaceAt(CHATBOX);
      await f.connection.dispatch([pick]);
      player.stopAction();
      let answers = 0;
      const yes = () => { answers++; };
      if (shared) {
        MultiChatboxPrompt.showPrompt("test", player, "Continue?", ["Yes", yes]);
      } else {
        const menu = new h.core.OptionDialogue(0, { executeOption: yes }, "Yes", "No");
        player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(menu), {});
      }
      const fresh = out.getSubInterfaceAt(CHATBOX);
      assert.ok(fresh && fresh !== original);
      const events = t.mock.method(h.PM, "emitCustomEvent");
      const clicks = t.mock.method(MultiChatboxPrompt, "handleInterfaceActionClick");
      const inputs = () => events.mock.calls.filter(c => c.arguments[0] === "player:input")
        .map(c => c.arguments[1].handled);
      f.connection.processTurnPackets();
      assert.deepEqual(inputs(), [false]);
      if (shared) {
        assert.equal(clicks.mock.callCount(), 1);
        assert.equal(clicks.mock.calls[0].arguments[0].clickedMount, original);
        assert.equal(clicks.mock.calls[0].result, true);
      }
      assert.equal(answers, 0);
      assert.equal(out.getSubInterfaceAt(CHATBOX), fresh);
      await send(f, { ...pick });
      assert.deepEqual(inputs(), [false, false]);
      if (shared) {
        assert.equal(clicks.mock.callCount(), 2);
        assert.equal(clicks.mock.calls[1].arguments[0].clickedMount, fresh);
        assert.equal(clicks.mock.calls[1].result, true);
      }
      assert.equal(answers, 1);
    });
  }
}

for (const wait of [0, 1]) {
  for (const stop of [false, true]) {
    test("queued ferry 219 replacement after " + wait + " ticks, stopAction=" + stop, async t => {
      const f = await passenger(t, "fare"), out = f.player.getPacketSender();
      h.ticks(f, wait);
      assert.equal(out.getChatboxGroupId(), 219);
      const pick = answer(f);
      await f.connection.dispatch([pick]);
      if (stop) f.player.stopAction();
      let answers = 0;
      const menu = new h.core.OptionDialogue(0, { executeOption() { answers++; } }, "A", "B", "C", "D", "E");
      f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(menu), {});
      const fresh = out.getSubInterfaceAt(CHATBOX);
      f.connection.processTurnPackets();
      assert.equal(answers, 0);
      assert.ok(out.getSubInterfaceAt(CHATBOX) === fresh);
      await send(f, { ...pick });
      assert.equal(answers, 1);
    });
  }

  test("queued ferry 217 replacement after " + wait + " ticks", async t => {
    const f = await passenger(t, "paid"), out = f.player.getPacketSender();
    h.ticks(f, wait);
    assert.equal(out.getChatboxGroupId(), 217);
    await f.connection.dispatch([answer(f)]);
    const chain = new h.core.DialogueChainBuilder().add(
      new h.core.PlayerDialogue(0, "Replacement"), new h.core.StatementDialogue(1, "Next"));
    f.player.getDialogueManager().startDialogues(chain, {});
    const fresh = out.getSubInterfaceAt(CHATBOX);
    f.connection.processTurnPackets();
    assert.ok(out.getSubInterfaceAt(CHATBOX) === fresh);
    await send(f, answer(f));
    assert.equal(out.getChatboxGroupId(), 229);
  });
}

const cancelAfterWatcher = require("./helpers/cancel-after-watcher.cjs");

test("ferry choice expires after a late cancelled force and update reset", async t => {
  const f = await passenger(t, "fare"), packet = answer(f);
  const checkReset = cancelAfterWatcher(f.player);
  h.tick(f);
  checkReset();
  await send(f, packet);
  for (let i = 0; i < 8 && h.shown(f); i++) await h.continueLine(f);
  h.ticks(f, 9);
  assert.equal(coins(f), 100);
  assert.notDeepEqual(where(f), DEST);
  assert.equal(h.shown(f), null);
});
