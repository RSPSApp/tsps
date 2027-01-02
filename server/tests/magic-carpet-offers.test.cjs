const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
const chat = (162 << 16) | 568, busy = 12393, coins = 995, spent = 4513;
const start = [3311, 3108, 0], end = [3350, 3003, 0];
const reply = { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 2 };
const inventory = { type: "widget_action", groupId: 161, childId: 62, widgetId: (161 << 16) | 62, slot: -1, itemId: -1, buttonNum: 1, opId: 1 };
const ride = f => f.player.getAttribute("magic-carpets:ride");
const purse = f => f.player.getInventory().getAmount(coins);
const send = async (f, packet) => { await f.connection.dispatch([packet]); f.connection.processTurnPackets(); };
before(() => h.setup([start, end], { definitions: true }));
after(() => h.teardown());

function actor(t, distance = 1) {
  const f = h.actor(t, { at: [3311, 3109 - distance, 0], done: [] });
  f.player.getInventory().adds(coins, 500);
  f.npc = h.spawn(f, 17, [3311, 3109, 0]);
  f.npc.getMovementQueue().setBlockMovement(true);
  h.ticks(f, 2);
  f.out = f.player.getPacketSender();
  return f;
}

async function open(f, talk = false) {
  await h.talk(f, f.npc, talk ? 1 : 3);
  if (talk) {
    for (let i = 0; i < 16; i++) {
      const line = h.shown(f);
      if (line?.who === "PLAYER" && line.text.includes("travel to Pollnivneach")) break;
      if (line?.who === "menu") {
        const pick = h.MultiChatboxPrompt.getPending(f.player).options.find(s => s === "Yes please." || s.includes("Pollnivneach"));
        await h.choose(f, pick);
      } else await h.continueLine(f);
    }
    assert.match(h.shown(f)?.text ?? "", /travel to Pollnivneach/);
  } else {
    assert.equal(h.shown(f)?.text, "Bedabin camp|Pollnivneach|Cancel");
  }
  h.tick(f);
  return talk ? { type: "dialogue_continue", widgetId: (f.out.getChatboxGroupId() << 16) | 5, childIndex: -1 } : reply;
}

for (const talk of [false, true]) {
  const label = talk ? "Talk-to" : "Travel";
  test(`${label} from three tiles, occupied Inventory, one fare and busy through step-off`, async t => {
    const f = actor(t, 3);
    f.out.sendConfig(spent, 110);
    const answer = await open(f, talk);
    assert.equal(f.player.getInventory().getItems()[0].getId(), coins);
    await send(f, inventory);
    h.tick(f);
    assert.ok(h.shown(f));
    assert.equal(f.out.getVarbit(busy), 1);
    await send(f, answer);
    await send(f, answer);
    assert.equal(purse(f), 300);
    assert.equal(f.out.getVarp(spent), 310);
    assert.ok(ride(f));
    h.ticks(f, 20);
    assert.equal(f.out.getVarbit(busy), 1);
    h.ticks(f, 60);
    assert.ok(f.player.getLocation().equals(new h.core.Location(...end)));
    assert.equal(f.out.getVarbit(busy), 0);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  });

  for (const type of ["amount", "input"]) for (const instant of [true, false]) {
    test(`${label} yields to ${instant ? "instant" : "held"} ${type} and retries`, async t => {
      const f = actor(t), answer = await open(f, talk), replies = [];
      const action = { execute: value => replies.push(value) };
      if (type === "amount") {
        f.player.setEnteredAmountAction(action);
        f.out.sendEnterAmountPrompt("How many?");
      } else {
        f.player.setEnteredSyntaxAction(action);
        f.out.sendEnterInputPrompt("Who?");
      }
      if (!instant) h.tick(f);
      await send(f, type === "amount" ? { type: "dialogue_amount", amount: 7 } : { type: "dialogue_input", value: "abc" });
      await send(f, answer);
      assert.deepEqual(replies, [type === "amount" ? 7 : "abc"]);
      assert.equal(purse(f), 500);
      assert.ok(!ride(f));
      await send(f, await open(f, talk));
      assert.equal(purse(f), 300);
    });
  }

  for (const why of ["remount", "make", "obstacle", "step", "force", "escape", "walk", "bank", "logout", "stop", "other talk"]) {
    test(`${label} drops a stale answer after ${why}`, async t => {
      const f = actor(t), { player, out } = f;
      const answer = await open(f, talk);
      if (why === "remount") out.sendSubInterface(chat, out.getChatboxGroupId(), 0);
      if (why === "make") out.sendCreationMenu(new h.core.CreationMenu("Make?", [1985], { execute() {} }));
      if (why === "obstacle") runner.run({ player }, [{ wait: 3 }], { busyVarbit: false });
      if (why === "step") player.setLocation(new h.core.Location(3310, 3108, 0));
      if (why === "force") player.setForceMovement(new h.core.ForceMovement(player.getLocation().clone(), new h.core.Location(2, 0), 0, 300, 1, -1));
      if (why === "escape") await send(f, { type: "interface_close" });
      if (why === "walk") await send(f, { type: "move", worldX: 3310, worldY: 3108, modifierFlags: 0, run: false });
      if (why === "bank") player.getBank(0).open();
      if (why === "logout") player.onLogout();
      if (why === "stop") h.PM.emitServerShutdown({});
      if (why === "other talk") player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "Other.")));
      const mount = out.getSubInterfaceAt(chat);
      await send(f, answer);
      h.tick(f);
      assert.equal(purse(f), 500);
      assert.ok(!ride(f));
      if (why === "bank") assert.equal(player.getInterfaceId(), 12);
      if (why === "make" || why === "remount") assert.equal(out.getSubInterfaceAt(chat), mount);
      if (why === "other talk") assert.equal(h.shown(f)?.text, "Other.");
      if (why === "bank") assert.equal(out.getVarbit(busy), 1);
      if (why === "obstacle") assert.ok(player.isLocked());
    });
  }
}

// The client's own clicks: All Settings (116:32), equipment stats (387:1), items kept on death (387:5), price checker (387:3), XP drops setup.
const windows = {
  "All Settings": [134, "1700740020ffffffff"],
  "equipment stats": [84, "5b01830001ffffffff01"],
  "items kept on death": [4, "5b01830005ffffffff01"],
  "the price checker": [464, "5b01830003ffffffff01"],
  "the XP drops setup": [137, "1900a00006ffffffff"],
  "a panel beside play": [31999],
};
async function show(f, name) {
  const [id, hex] = windows[name];
  if (hex) await send(f, decodeClientPackets(Buffer.from(hex, "hex"))[0]);
  else {
    h.core.CustomInterfaceRegistry.register({ groupId: id, widgets: [], lifecycle: { persistOnWorldInteraction: true, blocksGameplay: false } });
    f.out.sendInterface(id);
  }
  assert.equal(f.player.getInterfaceId(), id);
}

for (const talk of [false, true]) {
  const label = talk ? "Talk-to" : "Travel";
  for (const [name, [id]] of Object.entries(windows)) {
    // Talk-to's own last Continue doesn't set off under a window that stops play.
    if (talk && ![134, 31999].includes(id)) continue;
    test(`${label} goes on with ${name} opened over the offer`, async t => {
      const f = actor(t), answer = await open(f, talk);
      await show(f, name);
      h.ticks(f, 2);
      assert.ok(h.shown(f));
      await send(f, answer);
      assert.equal(purse(f), 300);
      assert.ok(ride(f));
      assert.equal(f.out.getVarbit(busy), 1);
      h.ticks(f, 80);
      assert.equal(f.out.getVarbit(busy), 0);
    });
  }
  for (const name of ["All Settings", "a panel beside play"]) test(`${label} opens with ${name} already open`, async t => {
    const f = actor(t);
    await show(f, name);
    enter(f, talk ? 1 : 3);
    h.ticks(f, 3);
    assert.ok(h.shown(f));
    assert.equal(f.out.getVarbit(busy), 1);
    if (talk) { await destinationMenu(f); await send(f, reply); await send(f, lineReply(217)); } else await send(f, reply);
    assert.equal(purse(f), 300);
  });
  if (talk) for (const name of Object.keys(windows)) test(`Talk-to goes on with ${name} opened over an earlier line`, async t => {
    const f = actor(t);
    enter(f, 1);
    await show(f, name);
    h.ticks(f, 2);
    assert.ok(h.shown(f));
    await destinationMenu(f);
    await send(f, reply);
    await send(f, lineReply(217));
    assert.equal(purse(f), 300);
  });
  test(`${label} leaves another feature's busy write alone and still answers`, async t => {
    const f = actor(t), answer = await open(f, talk);
    f.out.sendConfig(3077, f.out.getVarp(3077));
    h.tick(f);
    await send(f, answer);
    assert.equal(purse(f), 300);
    h.ticks(f, 80);
    assert.equal(f.out.getVarbit(busy), 1);
  });
}

for (const type of ["ANCIENT", "LUNAR", "ARCEUUS", "LEVER", "LADDER_UP", "PURO_PURO", "NORMAL", "TELE_TAB"]) {
  test(`Travel yields to ${type} without leaving busy`, async t => {
    const f = actor(t);
    await open(f);
    assert.equal(f.out.getVarbit(busy), 1);
    const landing = new h.core.Location(3223, 3218, 0);
    h.core.TeleportHandler.teleport(f.player, landing, h.core.TeleportType[type], false);
    await send(f, reply);
    h.ticks(f, 14);
    assert.ok(landing.equals(f.player.getLocation()));
    assert.equal(purse(f), 500);
    assert.equal(f.out.getVarbit(busy), 0);
  });
}

for (const kind of ["dialogue", "make", "busy", "packed", "movement", "Rub"]) {
  test(`a paid flight continues through another ${kind}`, async t => {
    const f = actor(t), { player, out } = f;
    await open(f);
    await send(f, reply);
    if (kind === "Rub") {
      player.getInventory().setItem(1, new h.core.Item(2554, 1));
      await send(f, { type: "widget_action", groupId: 149, childId: 0, widgetId: 149 << 16, slot: 1, itemId: 2554, buttonNum: 6, opId: 6 });
    }
    if (kind === "dialogue") player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "Other.")));
    if (kind === "make") out.sendCreationMenu(new h.core.CreationMenu("Make?", [1985], { execute() {} }));
    if (kind === "busy") out.setBusyModal(true);
    if (kind === "packed") out.sendConfig(3077, out.getVarp(3077));
    if (kind === "movement") player.getMovementQueue().setBlockMovement(true);
    h.tick(f);
    if (kind === "dialogue") assert.equal(h.shown(f)?.text, "Other.");
    if (kind === "make") assert.equal(out.getSubInterfaceAt(chat)?.groupId, 270);
    h.ticks(f, 80);
    assert.ok(player.getLocation().equals(new h.core.Location(...end)));
    assert.equal(purse(f), 300);
    if (kind === "busy" || kind === "packed") assert.equal(out.getVarbit(busy), 1);
    assert.equal(player.getMovementQueue().isMovementBlocked(), kind === "movement");
  });
}

test("a changed quote never charges a higher fare", async t => {
  const f = actor(t), ring = h.core.Equipment.RING_SLOT;
  f.player.getEquipment().setItem(ring, new h.core.Item(6465, 1));
  await open(f);
  f.player.getEquipment().setItem(ring, null);
  await send(f, reply);
  assert.equal(purse(f), 500);
  assert.ok(!ride(f));
});

test("Cancel and a missing fare release busy without moving or counting coins", async t => {
  const f = actor(t);
  await open(f);
  await send(f, { ...reply, childIndex: 3 });
  assert.equal(f.out.getVarbit(busy), 0);
  assert.equal(purse(f), 500);
  await open(f);
  f.player.getInventory().deleteNumber(coins, 301);
  const before = f.out.getVarp(spent);
  await send(f, reply);
  assert.equal(purse(f), 199);
  assert.equal(f.out.getVarp(spent), before);
  assert.equal(f.out.getVarbit(busy), 0);
  assert.ok(!ride(f));
});

test("a later teleport keeps its landing when a carpet task is stopped", async t => {
  const f = actor(t);
  await open(f);
  await send(f, reply);
  h.ticks(f, 15);
  const away = new h.core.Location(3222, 3218, 0);
  f.player.moveTo(away);
  ride(f).stop();
  h.ticks(f, 70);
  assert.ok(away.equals(f.player.getLocation()));
  assert.equal(f.out.getVarbit(busy), 0);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.player.getRenderAnimations(), null);
});

test("Talk-to replaces Travel and rejects a remounted topic menu before selection", async t => {
  const f = actor(t);
  await open(f);
  await send(f, { type: "npc_option", index: f.npc.getIndex(), clickType: 1 });
  for (let i = 0; i < 8 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
  assert.match(h.shown(f)?.text ?? "", /Yes please/);
  f.out.sendSubInterface(chat, 219, 0);
  const replacement = f.out.getSubInterfaceAt(chat);
  await send(f, { ...reply, childIndex: 1 });
  assert.equal(f.out.getSubInterfaceAt(chat), replacement);
  assert.equal(purse(f), 500);
  assert.ok(!h.shown(f));
});

const lineReply = group => ({ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 });
const travel = f => ({ type: "npc_option", index: f.npc.getIndex(), clickType: 3 });
function enter(f, clickType) {
  assert.ok(h.PM.emitNpcInteraction({ player: f.player, npc: f.npc, npcId: 17, clickType, handled: false }));
}

function unpaid(f) {
  assert.equal(purse(f), 500);
  assert.equal(f.out.getVarp(spent), 0);
  assert.ok(!ride(f));
}

for (const reopen of [false, true]) {
  test(`Travel and option in one batch, ${reopen ? "old menu" : "no menu"}`, async t => {
    const f = actor(t);
    if (reopen) await open(f);
    await f.connection.dispatch([travel(f), reply]);
    f.connection.processTurnPackets();
    unpaid(f);
    assert.equal(h.shown(f)?.text, "Bedabin camp|Pollnivneach|Cancel");
    await send(f, reply);
    assert.equal(purse(f), 300);
  });
}

async function destinationMenu(f) {
  for (let i = 0; i < 8 && !h.MultiChatboxPrompt.getPending(f.player); i++) await send(f, lineReply(f.out.getChatboxGroupId()));
  const yes = h.MultiChatboxPrompt.getPending(f.player).options.indexOf("Yes please.");
  assert.ok(yes >= 0);
  await send(f, { ...reply, childIndex: yes + 1 });
  for (let i = 0; i < 8 && !h.MultiChatboxPrompt.getPending(f.player); i++) await send(f, lineReply(f.out.getChatboxGroupId()));
  assert.match(h.MultiChatboxPrompt.getPending(f.player).options[1], /Pollnivneach/);
}

for (const widgetId of [5, 0]) for (const held of [false, true]) {
  const packet = { ...inventory, groupId: 217, childId: 5, widgetId };
  const label = `217 widgetId ${widgetId}, ${held ? "held" : "immediate"}`;

  test(`${label} cannot advance a replacement player line`, async t => {
    const f = actor(t);
    enter(f, 1);
    await f.connection.dispatch([packet]);
    otherBox(f, 217);
    const mount = f.out.getSubInterfaceAt(chat);
    if (held) h.core.TaskManager.process();
    f.connection.processTurnPackets();
    assert.equal(f.out.getSubInterfaceAt(chat), mount);
    await send(f, lineReply(217));
    assert.notEqual(f.out.getSubInterfaceAt(chat), mount);
    unpaid(f);
  });

  test(`${label} cannot answer a batched confirmation`, async t => {
    const f = actor(t);
    enter(f, 1);
    await destinationMenu(f);
    await f.connection.dispatch([reply, packet]);
    if (held) h.core.TaskManager.process();
    f.connection.processTurnPackets();
    unpaid(f);
    assert.match(h.shown(f)?.text ?? "", /travel to Pollnivneach/);
    await send(f, lineReply(217));
    assert.equal(purse(f), 300);
  });
}

for (const [groupId, childId] of [[219, 1], [239, 15], [161, 62]]) {
  test(`widget group ${groupId} with packed 217 stays with core`, async t => {
    const f = actor(t);
    const answer = await open(f, true);
    const packet = { ...inventory, groupId, childId, widgetId: (217 << 16) | 5 };
    const input = { player: f.player, packet, clickedMount: null, handled: false };
    h.PM.emitCustomEvent("player:input", input);
    assert.equal(input.handled, false);
    await send(f, answer);
    assert.equal(purse(f), 300);
  });
}

test("Talk-to waits for a Continue sent after the confirmation appeared", async t => {
  const f = actor(t);
  await h.talk(f, f.npc);
  await destinationMenu(f);
  await f.connection.dispatch([reply, lineReply(217)]);
  f.connection.processTurnPackets();
  unpaid(f);
  assert.match(h.shown(f).text, /travel to Pollnivneach/);
  await send(f, lineReply(217));
  assert.equal(purse(f), 300);
});

for (const talk of [false, true]) {
  const label = talk ? "Talk-to" : "Travel";
  test(`${label} cannot board between requestLogout and world removal`, async t => {
    const f = actor(t), answer = await open(f, talk);
    await f.connection.dispatch([answer]);
    f.player.requestLogout();
    try {
      assert.ok(f.player.isLeavingWorld() && f.player.isRegistered());
      f.connection.processTurnPackets();
      unpaid(f);
      assert.equal(f.out.getVarbit(busy), 0);
    } finally {
      const queue = h.core.World.getRemovePlayerQueue(), index = queue.indexOf(f.player);
      if (index >= 0) queue.splice(index, 1);
    }
  });

  for (const movement of ["queued step", "stopped force", "stopped force after flag reset"]) {
    test(`${label} yields to ${movement} before payment and retries`, async t => {
      const f = actor(t), { player } = f, queue = player.getMovementQueue();
      await f.connection.dispatch([await open(f, talk)]);
      if (movement === "queued step") {
        queue.addFirstStep(new h.core.Location(3309, 3108, 0));
        assert.equal(queue.size(), 2);
      } else {
        const force = new h.core.ForceMovement(player.getLocation().clone(), new h.core.Location(2, 0), 0, 300, 1, -1);
        const task = new h.core.ForceMovementTask(player, 5, force);
        h.core.TaskManager.submit(task);
        task.stop();
        assert.equal(player.getForceMovement(), null);
        if (movement.endsWith("reset")) player.resetUpdating();
      }
      f.connection.processTurnPackets();
      unpaid(f);
      assert.equal(f.out.getVarbit(busy), 0);
      if (movement === "queued step") assert.equal(queue.size(), 2);
      h.ticks(f, 3);
      await send(f, await open(f, talk));
      assert.equal(purse(f), 300);
    });
  }

  test(`${label} yields to a replaced walk without clearing its steps`, async t => {
    const f = actor(t), queue = f.player.getMovementQueue();
    queue.addFirstStep(new h.core.Location(3309, 3108, 0));
    enter(f, talk ? 1 : 3);
    if (talk) {
      await destinationMenu(f);
      await send(f, reply);
      assert.match(h.shown(f).text, /travel to Pollnivneach/);
    }
    await f.connection.dispatch([talk ? lineReply(217) : reply]);
    assert.equal(queue.size(), 2);
    queue.addFirstStep(new h.core.Location(3313, 3108, 0));
    const replacement = queue.pointsReturn();
    assert.equal(replacement.length, 2);
    f.connection.processTurnPackets();
    unpaid(f);
    assert.equal(f.out.getVarbit(busy), 0);
    assert.ok(!h.shown(f));
    assert.equal(queue.size(), 2);
    queue.pointsReturn().forEach((point, i) => assert.equal(point, replacement[i]));
  });

  for (const run of [false, true]) test(`${label} preserves an existing ${run ? "run" : "walk"}`, t => {
    const f = actor(t), queue = f.player.getMovementQueue();
    f.player.setRunning(run);
    queue.addFirstStep(new h.core.Location(3309, 3108, 0));
    enter(f, talk ? 1 : 3);
    assert.equal(queue.size(), 2);
    const mount = f.out.getSubInterfaceAt(chat);
    assert.ok(mount);
    h.ticks(f, 4);
    assert.equal(queue.size(), 0);
    assert.equal(f.out.getSubInterfaceAt(chat), mount);
  });
}

function carpetBox(t, f, group, first) {
  if (group === 231 && !first) {
    const emit = h.PM.emitCustomEvent;
    t.mock.method(h.PM, "emitCustomEvent", function (name, event) {
      if (event.player === f.player && name === "npc-dialogue:start") {
        event.steps = [{ npc: "First." }, { player: "Next." }];
      }
      return emit.call(this, name, event);
    });
  }
  enter(f, group === 219 ? 3 : 1);
  if (group === 231 && first) return send(f, lineReply(217));
}

function otherBox(f, group, shared, selected) {
  const { DialogueChainBuilder, NpcDialogue, PlayerDialogue, StatementDialogue, OptionDialogue } = h.core;
  if (shared) return h.MultiChatboxPrompt.showPrompt("test", f.player, "Other", ["A", selected, "B", selected]);
  const first = group === 231 ? new NpcDialogue(0, 17, "First.")
    : group === 217 ? new PlayerDialogue(0, "First.")
    : new OptionDialogue(0, { executeOption: selected }, "A", "B");
  f.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(first).add(new StatementDialogue(1, "Next.")));
}

for (const [group, shared] of [[231], [217], [219], [219, true]]) {
  for (const widget of [false, true]) for (const carpetLast of [false, true]) {
    const type = widget ? "widget_action" : "dialogue_continue";
    test(`${type} across ${shared ? "shared" : "native"} ${group} replacement, carpet ${carpetLast ? "last" : "first"}`, async t => {
      const f = actor(t);
      let calls = 0;
      const show = carpet => carpet ? carpetBox(t, f, group, !carpetLast) : otherBox(f, group, shared, () => calls++);
      const answer = group === 219 ? reply : lineReply(group);
      const packet = widget ? { ...inventory, groupId: group, widgetId: answer.widgetId,
        childId: answer.widgetId & 65535, slot: answer.childIndex } : answer;
      await show(!carpetLast);
      assert.equal(f.out.getChatboxGroupId(), group);
      await f.connection.dispatch([packet]);
      await show(carpetLast);
      const mount = f.out.getSubInterfaceAt(chat);
      assert.equal(mount.groupId, group);
      f.connection.processTurnPackets();
      assert.equal(f.out.getSubInterfaceAt(chat), mount);
      assert.equal(calls, 0);
      unpaid(f);
      await send(f, packet);
      if (group === 219 && !carpetLast) assert.equal(calls, 1);
      else if (group === 219) assert.equal(purse(f), 300);
      else assert.notEqual(f.out.getSubInterfaceAt(chat), mount);
    });
  }
}

test("a retired confirmation callback cannot spend a replacement Travel offer", async t => {
  const f = actor(t), emit = h.PM.emitCustomEvent;
  let confirm;
  t.mock.method(h.PM, "emitCustomEvent", function (name, event) {
    const result = emit.call(this, name, event);
    if (name === "npc-dialogue:line" && event.player === f.player && event.step.player?.includes("travel to Pollnivneach")) {
      confirm = event.after;
    }
    return result;
  });
  await open(f, true);
  enter(f, 3);
  confirm();
  unpaid(f);
  await send(f, reply);
  assert.equal(purse(f), 300);
});

test("a menu opened by Continue cannot answer a native option after retirement", async t => {
  const f = actor(t);
  await h.talk(f, f.npc);
  await send(f, lineReply(217));
  await send(f, lineReply(231));
  assert.match(h.shown(f).text, /Yes please/);
  await f.connection.dispatch([reply]);
  let calls = 0;
  otherBox(f, 219, false, () => calls++);
  h.core.TaskManager.process();
  h.core.TaskManager.process();
  f.connection.processTurnPackets();
  assert.equal(calls, 0);
  await send(f, reply);
  assert.equal(calls, 1);
});
