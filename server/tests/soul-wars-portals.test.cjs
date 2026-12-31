const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const W = require("./helpers/boss-world.cjs");
let core;
const chat = (162 << 16) | 568, hud = (161 << 16) | 8;
before(async () => {
  ({ core } = await W.start([[2206, 2858], [2199, 2842], [3082, 3473], [3156, 10025]]));
});
after(W.stop);

async function click(p, name, x, y, clickType = 1) {
  await W.send(p, { type: "object_option", id: core.CacheDefinitions.getLocId("soul_wars_" + name), x, y, clickType });
  W.tick();
}
const leave = (p, op) => click(p, "leave_soulwars_portal", 2205, 2857, op);
const answer = p => W.send(p, { type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: 1 });

for (const [name, x, y, start, op] of [
  ["edgeville", 3082, 3473, [3082, 3476], 2], ["enclave", 3156, 10025, [3158, 10027], 3],
]) test(name + " entry and direct return play the portal sound once each", async t => {
  const p = W.player(t, start), out = p.getPacketSender(), sounds = [];
  const send = out.sendSound.bind(out);
  out.sendSound = (...args) => { sounds.push(args[0]); return send(...args); };
  await click(p, name + "_portal", x, y);
  assert.ok(W.until(() => out.isSubInterfaceOpen(434), 15));
  assert.ok(p.getLocation().equals(new core.Location(2206, 2858, 0)));
  await leave(p, op);
  assert.ok(W.until(() => p.getLocation().equals(new core.Location(...start, 0)), 10));
  assert.deepEqual(sounds.filter(id => id === 200), [200, 200]);
  assert.equal(out.isSubInterfaceOpen(434), false);
});

for (const waiting of [false, true]) {
  for (const kind of ["remount", "modal", "move", "hold", "busy", "config", "inventory"]) {
    test((waiting ? "barrier" : "portal") + " answer after " + kind, async t => {
      const p = W.player(t, waiting ? [2198, 2842] : [2206, 2858]), out = p.getPacketSender();
      p.getInventory().adds(526, 1);
      if (kind === "modal") p.setPlayerBot(true);
      if (waiting) await click(p, "main_waiting_area_barrier", 2199, 2842);
      else await leave(p, 1);
      assert.ok(W.until(() => out.isChatboxInterface(219), 10));
      const from = p.getLocation().clone();
      if (kind === "remount") out.sendSubInterface(chat, 219, 0);
      if (kind === "modal") out.sendInterface(392);
      if (kind === "move") p.moveTo(from.clone());
      if (kind === "hold") p.getMovementQueue().setBlockMovement(true).setBlockMovement(false);
      if (kind === "busy") out.sendVarbit(12393, 1);
      if (kind === "config") out.sendConfig(3077, 65536);
      if (kind === "inventory") {
        await W.click(p, 161, 62, 0);
        W.tick();
        assert.ok(out.isChatboxInterface(219));
      }
      const mount = out.getSubInterfaceAt(chat), writes = out.getBusyWrites();
      await answer(p);
      W.tick();
      assert.equal(p.getLocation().equals(from), kind !== "inventory");
      if (kind === "remount") assert.equal(out.getSubInterfaceAt(chat), mount);
      if (kind === "modal") assert.equal(p.getInterfaceId(), 392);
      if (kind === "busy" || kind === "config") assert.equal(out.getBusyWrites(), writes);
    });
  }
}

test("leaving the lobby preserves a replacement HUD", t => {
  const p = W.player(t, [2206, 2858]), out = p.getPacketSender();
  assert.ok(W.until(() => out.isSubInterfaceOpen(434), 10));
  out.sendSubInterface(hud, 392, 1);
  const replacement = out.getSubInterfaceAt(hud);
  p.moveTo(new core.Location(3082, 3476, 0));
  W.tick(2);
  assert.equal(out.getSubInterfaceAt(hud), replacement);
});

for (const type of ["dialogue_continue", "widget_action"]) for (const native of [true, false]) {
  const reply = p => type === "widget_action" ? W.click(p, 219, 1, 1, { op: 2 }) : answer(p);
  const kind = native ? "dialogue" : "prompt";
  function replace(p, replies) {
    if (native) {
      const chain = new core.DialogueChainBuilder();
      chain.add(new core.OptionDialogue(0, { executeOption: n => replies.push(Number(n)) }, "Yes", "No"));
      p.getDialogueManager().startDialogues(chain);
    } else {
      core.MultiChatboxPrompt.showPrompt("test", p, "Continue?", ["Yes", () => replies.push(1)]);
    }
  }

  test("queued exit " + type + " cannot answer a replacement " + kind, async t => {
    const p = W.player(t, [2206, 2858]), replies = [];
    await leave(p, 1);
    assert.ok(W.until(() => p.getPacketSender().isChatboxInterface(219), 10));
    await reply(p);
    replace(p, replies);
    W.tick();
    assert.deepEqual(replies, []);
    await reply(p);
    W.tick();
    assert.deepEqual(replies, [1]);
  });

  test("queued " + kind + " " + type + " cannot answer a replacement exit", async t => {
    const p = W.player(t, [2206, 2858]), replies = [];
    assert.ok(W.until(() => p.getPacketSender().isSubInterfaceOpen(434), 10));
    replace(p, replies);
    const from = p.getLocation().clone();
    await reply(p);
    const { PluginManager } = require("../dist/plugins/PluginManager");
    const objectId = core.CacheDefinitions.getLocId("soul_wars_leave_soulwars_portal");
    const object = new core.GameObject(objectId, new core.Location(2205, 2857, 0), 10, 0, null);
    assert.ok(PluginManager.emitObjectInteraction({ player: p, object, objectId, location: object.getLocation(),
      clickType: 1, option: "Enter", handled: false }));
    const mount = p.getPacketSender().getSubInterfaceAt(chat);
    W.tick();
    assert.equal(p.getPacketSender().getSubInterfaceAt(chat), mount);
    assert.deepEqual(replies, []);
    assert.ok(p.getLocation().equals(from));
    assert.ok(p.getPacketSender().isChatboxInterface(219));
    await reply(p);
    W.tick();
    assert.ok(p.getLocation().equals(new core.Location(3082, 3476, 0)));
  });
}

test("a stopped ForceMovementTask expires a queued portal exit but allows a fresh retry", async t => {
  const p = W.player(t, [2206, 2858]), out = p.getPacketSender();
  const from = p.getLocation().clone();
  await leave(p, 1);
  assert.ok(W.until(() => out.isChatboxInterface(219), 10));
  await answer(p);
  const movement = new core.ForceMovement(from.clone(), new core.Location(1, 0, 0), 0, 30, 0, -1);
  const task = new core.ForceMovementTask(p, 4, movement);
  core.TaskManager.submit(task);
  assert.equal(p.getForceMovement(), movement);
  task.stop();
  assert.equal(p.getForceMovement(), null);
  W.tick();
  assert.ok(p.getLocation().equals(from));
  assert.equal(out.isChatboxInterface(219), false);

  await leave(p, 1);
  assert.ok(W.until(() => out.isChatboxInterface(219), 10));
  await answer(p);
  W.tick();
  assert.ok(p.getLocation().equals(new core.Location(3082, 3476, 0)));
});
