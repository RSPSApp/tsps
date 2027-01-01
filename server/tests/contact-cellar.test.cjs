const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { Server } = require("../dist/Server");
const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
const at = [2766, 5131, 0];
const target = [2166, 4409, 2];
const temple = [3315, 2796, 0];
const guard = { type: "object_option", id: 20340, x: 2766, y: 5130, clickType: 1 };
const again = { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 };
const bits = "quest.contact.bits";
const sender = f => f.player.getPacketSender();
const send = (f, ...packets) => f.connection.dispatch(packets);
const point = f => {
  const l = f.player.getLocation();
  return [l.getX(), l.getY(), l.getZ()];
};

before(async () => {
  h.key = "contact";
  await h.setup([at, target, temple, [3305, 2801], [3222, 3218]], { definitions: true });
  h.tick = h.worldTick;
});
after(() => h.teardown());

async function warning(t, flags = 16, count = 1) {
  const f = h.actor(t, { at, stage: 40, items: [594, 590], attributes: {
    [bits]: flags, "warning-screens:warning-2": count, "account:onboarded": true,
  } });
  h.ticks(f, 3);
  await h.clickObject(f, guard.id, [guard.x, guard.y]);
  assert.equal(h.shown(f)?.text, "Be careful down there!");
  return f;
}

test("the first warning counts at the first line and sets downstairs only on landing", async t => {
  const f = await warning(t, 0, 0);
  assert.equal(sender(f).getVarbit(3852), 1);
  assert.equal(sender(f).getVarbit(12393), 1);
  for (let i = 0; i < 14; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "Good luck!");
  assert.equal(sender(f).getVarbit(3279), 0);
  await h.continueLine(f);
  assert.deepEqual(point(f), at);
  assert.equal(f.animations.at(-1).id, 827);
  h.tick(f);
  assert.deepEqual(point(f), target);
  assert.equal(sender(f).getVarbit(3279), 1);
  assert.equal(sender(f).getVarbit(12393), 0);
});

for (const count of [1, 6, 7]) test("repeat warning with occupied Inventory tab, count " + count, async t => {
  const f = await warning(t, 16, count);
  assert.equal(f.player.getInventory().get(0).getId(), 594);
  await h.dispatch(f, { type: "widget_action", groupId: 161, childId: 62, widgetId: (161 << 16) | 62, slot: 0, buttonNum: 1, opId: 1 });
  assert.equal(h.shown(f)?.text, "Be careful down there!");
  await h.continueLine(f);
  h.tick(f);
  assert.deepEqual(point(f), target);
  if (count === 1) assert.equal(sender(f).getVarbit(3852), 2);
  assert.equal(f.player.getAttribute("warning-screens:warning-2"), count === 1 ? 2 : count);
});

test("a queued reply to a replaced guard cannot descend on the new warning", async t => {
  const f = await warning(t);
  const old = sender(f).getSubInterfaceAt((162 << 16) | 568);
  await h.dispatch(f, { type: "interface_close" });
  await h.clickObject(f, guard.id, [guard.x, guard.y]);
  assert.notEqual(sender(f).getSubInterfaceAt((162 << 16) | 568), old);
  h.PM.emitInterfaceActionClick({ player: f.player, clickedMount: old, groupId: 231, childId: 5,
    buttonId: again.widgetId, action: -1, handled: false });
  h.ticks(f, 2);
  assert.deepEqual(point(f), at);
  assert.equal(h.shown(f)?.text, "Be careful down there!");
  await h.continueLine(f);
  h.tick(f);
  assert.deepEqual(point(f), target);
});

async function stopCalledOff() {
  await new Promise(resolve => Server.shutdown("test", {
    afterPersist() { throw new Error("cancel test shutdown"); }, onCancelled: resolve,
  }));
  assert.equal(Server.shuttingDown, false);
}

const exits = {
  "walk": async f => {
    await send(f, { type: "move", worldX: 2765, worldY: 5131, modifierFlags: 0, run: false });
    f.connection.processTurnPackets();
  },
  "same tile": f => f.player.moveTo(f.player.getLocation().clone()),
  "busy rewrite": f => sender(f).sendVarbit(12393, 1),
  "minimap rewrite": f => sender(f).sendVarbit(6719, 0),
  "movement only": f => runner.run({ player: f.player }, [{ wait: 5 }], { busyVarbit: false }),
  "interaction cleared": f => h.PM.emitCustomEvent("player:interaction-cleared", { player: f.player, reason: "interface" }),
  "transient modal": f => { sender(f).sendInterface(94); sender(f).sendInterfaceRemoval(); },
  "held prompt": f => { f.player.setEnteredAmountAction({ execute() {} }); sender(f).sendEnterAmountPrompt("Amount?"); },
  "held text": f => { f.player.setEnteredSyntaxAction({ execute() {} }); sender(f).sendEnterInputPrompt("Name?"); },
  "instant text": async f => {
    let answer;
    f.player.setEnteredSyntaxAction({ execute(value) { answer = value; } });
    sender(f).sendEnterInputPrompt("Name?");
    await send(f, { type: "dialogue_input", value: "name" });
    f.connection.processTurnPackets();
    assert.equal(answer, "name");
  },
  "instant prompt": async f => {
    let deliveries = 0;
    f.player.setEnteredAmountAction({ execute() { deliveries++; } });
    sender(f).sendEnterAmountPrompt("Amount?");
    await send(f, { type: "dialogue_amount", amount: 3 });
    f.connection.processTurnPackets();
    assert.equal(deliveries, 1);
  },
  replacement: f => f.player.getDialogueManager().startDialogues(
    new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "Replacement."))),
  death: f => { f.player.setHitpoints(0); f.player.appendDeath(); },
  logout: f => { f.player.requestLogout(); h.core.World.process(); assert.equal(f.player.isRegistered(), false); },
  shutdown: stopCalledOff,
};
for (const type of ["ANCIENT", "LUNAR", "ARCEUUS", "LEVER", "LADDER_UP", "PURO_PURO"]) {
  exits[type] = f => h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType[type], false);
}

for (const [way, leave] of Object.entries(exits)) {
  for (const phase of ["guard", "climb"]) test(phase + " interrupted by " + way, async t => {
    const f = await warning(t);
    if (phase === "climb") await h.continueLine(f);
    await leave(f);
    if (way !== "logout") {
      if (phase === "guard") {
        await send(f, { ...again });
        if (way.startsWith("instant ")) f.connection.processTurnPackets();
      }
      h.ticks(f, 2);
    }
    assert.notDeepEqual(point(f), target);
    if (way === "replacement") assert.equal(h.shown(f)?.text, "Replacement.");
    if (way === "busy rewrite") assert.equal(sender(f).getVarbit(12393), 1);
    if (way.startsWith("held ")) assert.ok(sender(f).hasInputPrompt());
    if (way === "movement only") assert.ok(f.player.getMovementQueue().isMovementBlocked());
    if (way === "shutdown" || way === "logout") assert.equal(sender(f).getVarbit(12393), 0);
    if (way === "shutdown" || way.startsWith("instant ")) {
      await h.clickObject(f, guard.id, [guard.x, guard.y]);
      assert.equal(h.shown(f)?.text, "Be careful down there!");
    }
  });
}

test("two guard replies queued on one line advance it once", async t => {
  const f = await warning(t, 0, 0);
  await send(f, { ...again }, { ...again });
  h.tick(f);
  assert.equal(h.shown(f)?.text, "I will, I will.");
  assert.deepEqual(point(f), at);
});

for (const value of [{ toString: null }, [4], true, -2, 2.8, "3", 9]) {
  test("malformed warning " + JSON.stringify(value) + " counts from zero", async t => {
    const f = await warning(t, 16, value);
    assert.equal(f.player.getAttribute("warning-screens:warning-2"), 1);
    assert.equal(sender(f).getVarbit(3852), 1);
  });
}

async function jex(t, flags = 16) {
  const f = h.actor(t, { at: [3305, 2800, 0], stage: 40, items: [590], attributes: { [bits]: flags } });
  const npc = h.spawn(f, 3875, [3305, 2801, 0]);
  h.ticks(f, 3);
  await h.talk(f, npc);
  await h.continueLine(f);
  assert.match(h.shown(f)?.text, /investigation/);
  await h.continueLine(f);
  return f;
}

for (const flags of [0, 16]) test("Jex third line at stage 40 with flags " + flags, async t => {
  const f = await jex(t, flags);
  assert.equal(h.shown(f)?.text, flags ? "Not bad. Hopefully I'll make some real progress soon."
    : "I haven't made it down to the tunnels yet.");
});

const playerReply = { ...again, widgetId: (217 << 16) | 5 };
test("Jex keeps occupied Inventory usable and two Continues pass two lines, not the menu after them", async t => {
  const f = await jex(t);
  await h.dispatch(f, { type: "widget_action", groupId: 161, childId: 62, widgetId: (161 << 16) | 62, slot: 0, buttonNum: 1, opId: 1 });
  assert.match(h.shown(f)?.text, /^Not bad/);
  await send(f, { ...playerReply }, { ...playerReply });
  h.tick(f);
  assert.equal(h.shown(f)?.text, "Could you tell me more about the lesser gods?|I'd better get going.");
});

for (const group of [217, 229]) test("Jex reply leaves replacement " + group + " usable", async t => {
  const f = await jex(t);
  await send(f, group === 217 ? { ...playerReply } : { ...again, widgetId: (229 << 16) | 4 });
  const line = group === 217 ? new h.core.PlayerDialogue(0, "Replacement.") : new h.core.StatementDialogue(0, "Replacement.");
  const manager = f.player.getDialogueManager();
  manager.startDialogues(new h.core.DialogueChainBuilder().add(line));
  h.tick(f);
  assert.equal(manager.getCurrent(), line);
  await h.continueLine(f);
  assert.equal(manager.isActive(), false);
});

for (const flags of [0, 16]) test("Jex menu swap with flags " + flags, async t => {
  const f = await jex(t, flags);
  for (let i = 0; i < 10 && !h.MultiChatboxPrompt.getPending(f.player); i++) await h.continueLine(f);
  assert.ok(h.MultiChatboxPrompt.getPending(f.player));
  await send(f, { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 });
  let calls = 0;
  h.MultiChatboxPrompt.showPrompt("replacement", f.player, "Replacement?", ["Yes", () => calls++, "No", () => {}]);
  h.tick(f);
  assert.equal(calls, 0);
  await h.choose(f, "Yes");
  assert.equal(calls, 1);
});

const covers = {
  equipment: async f => {
    await h.dispatch(f, { type: "widget_action", widgetId: (387 << 16) | 1, groupId: 387, childId: 1, buttonNum: 1, simple: true });
    assert.equal(f.player.getInterfaceId(), 84);
  },
  force: f => f.player.setForceMovement(new h.core.ForceMovement(f.player.getLocation().clone(), new h.core.Location(0, 2), 0, 60, 0, 819)),
  "movement only": exits["movement only"],
  "instant prompt": exits["instant prompt"],
  "instant text": exits["instant text"],
  "held prompt": f => {
    f.player.setEnteredAmountAction({ execute(value) { f.answer = value; } });
    sender(f).sendEnterAmountPrompt("Amount?");
  },
  "held text": f => {
    f.player.setEnteredSyntaxAction({ execute(value) { f.answer = value; } });
    sender(f).sendEnterInputPrompt("Name?");
  },
};
for (const [name, cover] of Object.entries(covers)) test("Jex stops under " + name, async t => {
  const f = await jex(t);
  await cover(f);
  await send(f, { ...playerReply });
  f.connection.processTurnPackets();
  h.tick(f);
  assert.equal(h.shown(f), null);
  if (name.startsWith("held")) {
    assert.ok(sender(f).hasInputPrompt());
    const text = name === "held text";
    await send(f, text ? { type: "dialogue_input", value: "name" } : { type: "dialogue_amount", amount: 3 });
    f.connection.processTurnPackets();
    assert.equal(f.answer, text ? "name" : 3);
  }
  if (name === "equipment") assert.equal(f.player.getInterfaceId(), 84);
});

test("the temple climb owns busy only until landing", async t => {
  const f = h.actor(t, { at: temple, stage: 40 });
  h.ticks(f, 3);
  await send(f, { type: "object_option", id: 20275, x: 3315, y: 2797, clickType: 1 });
  for (let i = 0; i < 6 && !f.animations.some(a => a.id === 827); i++) h.tick(f);
  assert.equal(sender(f).getVarbit(12393), 1);
  h.tick(f);
  assert.deepEqual(point(f), [2765, 5131, 0]);
  assert.equal(sender(f).getVarbit(12393), 0);
});

test("a queued Continue cannot dismiss a different NPC on the same widget", async t => {
  const f = await warning(t);
  await send(f, { ...again });
  f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder()
    .add(new h.core.NpcDialogue(0, 3875, "Replacement.", "Jex")));
  h.ticks(f, 2);
  assert.equal(h.shown(f)?.text, "Replacement.");
  assert.deepEqual(point(f), at);
});

test("a replacement subinterface survives cancellation of the guard", async t => {
  const f = await warning(t);
  const targetUid = (162 << 16) | 568;
  sender(f).sendSubInterface(targetUid, 231, 0);
  const replacement = sender(f).getSubInterfaceAt(targetUid);
  h.ticks(f, 2);
  assert.equal(sender(f).getSubInterfaceAt(targetUid), replacement);
  assert.equal(sender(f).getVarbit(12393), 0);
});
