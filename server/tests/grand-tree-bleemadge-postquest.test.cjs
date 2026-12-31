// Run after `yarn build`: node --test tests/grand-tree-bleemadge-postquest.test.cjs
// The Grand Tree: after the quest, Captain Bleemadge (10459 at his Sindarpos glider tile;
// Talk-to is his third option) offers the glider menu (Transcript:Captain Bleemadge,
// "standard-dialogue-after-completing-the-grand-tree") instead of the pre-quest
// "Welcome to Gnome Air!" talk. Choosing "Can you take me on the glider?" ends with the
// transcript's open_interface step, which opens the glider map (138) through the same entry
// point as the direct Glider option; picking Ta Quir Priw then flies there. Before the
// quest he still gives the welcome (control).
// Real packets, plugins, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "grand_tree";

const BLEEMADGE = 10459, TALK_TO = 3, STAGE_COMPLETE = 160;
const PILOT_TILE = [2850, 3498, 0], PLAYER_TILE = [2849, 3498, 0];
const GLIDER_MAP = 138, TA_QUIR_PRIW_BUTTON = 4, TA_QUIR_PRIW = [2465, 3500];
before(() => h.setup([[2849, 3498], [3284, 3212], [2464, 3501], [2970, 2973], [2711, 2802], [2549, 2972]], { definitions: true }));
after(() => h.teardown());

function actor(t, stage) {
  const f = h.actor(t, { at: PLAYER_TILE, stage });
  const npc = h.spawn(f, BLEEMADGE, PILOT_TILE);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), BLEEMADGE);
  return { f, npc };
}

test("post-quest Bleemadge offers the glider menu and the flight works", async (t) => {
  const { f, npc } = actor(t, STAGE_COMPLETE);
  const lines = await h.converse(f, () => h.talk(f, npc, TALK_TO), ["Can you take me on the glider?"]);
  assert.ok(lines.some((line) => line.includes("Can you take me on the glider?")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("Of course!")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("Welcome to Gnome Air!")), JSON.stringify(lines));
  assert.equal(f.player.getInterfaceId(), GLIDER_MAP, "the transcript's map action opens the glider map");
  await f.connection.dispatch([{ type: "widget_action", widgetId: (GLIDER_MAP << 16) | TA_QUIR_PRIW_BUTTON, groupId: GLIDER_MAP, childId: TA_QUIR_PRIW_BUTTON, buttonNum: 1, slot: -1, itemId: -1 }]);
  for (let i = 0; i < 12; i++) h.tick(f);
  const at = f.player.getLocation();
  assert.deepEqual([at.getX(), at.getY()], TA_QUIR_PRIW);
});

test("a walk in the same turn as the final Continue cancels the delayed map", async (t) => {
  const { f, npc } = actor(t, STAGE_COMPLETE);
  await h.talk(f, npc, TALK_TO);
  await h.choose(f, "Can you take me on the glider?");
  // Continue past the player's line and Bleemadge's "Of course!" to the map action,
  // dispatching a walk in the same turn as that final Continue.
  await h.continueLine(f);
  assert.ok(h.shown(f)?.text?.includes("Of course!"), JSON.stringify(h.shown(f)));
  const group = f.player.getPacketSender().getChatboxGroupId();
  await f.connection.dispatch([
    { type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 },
    { type: "move", worldX: PILOT_TILE[0] + 3, worldY: PILOT_TILE[1], modifierFlags: 0 },
  ]);
  for (let turn = 1; turn <= 4; turn++) {
    h.tick(f);
    assert.notEqual(f.player.getInterfaceId(), GLIDER_MAP, `turn ${turn}: the delayed map must not open after walking away`);
  }
  const at = f.player.getLocation();
  assert.notDeepEqual([at.getX(), at.getY()], [PLAYER_TILE[0], PLAYER_TILE[1]], "the walk really moved the player");
});

async function toFinalLine(t) {
  const { f, npc } = actor(t, STAGE_COMPLETE);
  await h.talk(f, npc, TALK_TO);
  await h.choose(f, "Can you take me on the glider?");
  await h.continueLine(f);
  assert.ok(h.shown(f)?.text?.includes("Of course!"), JSON.stringify(h.shown(f)));
  return { f, npc };
}
const finalContinue = (f) => {
  const group = f.player.getPacketSender().getChatboxGroupId();
  return { type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 };
};

test("a close in the same turn as the final Continue cancels the delayed map", async (t) => {
  const { f } = await toFinalLine(t);
  await f.connection.dispatch([finalContinue(f), { type: "interface_close" }]);
  for (let turn = 1; turn <= 4; turn++) {
    h.tick(f);
    assert.notEqual(f.player.getInterfaceId(), GLIDER_MAP, `turn ${turn}: the delayed map must not open after a close`);
  }
});

test("a new Talk-to in the same turn as the final Continue cancels the delayed map", async (t) => {
  const { f, npc } = await toFinalLine(t);
  await f.connection.dispatch([finalContinue(f), { type: "npc_option", index: npc.getIndex(), clickType: TALK_TO }]);
  for (let turn = 1; turn <= 4; turn++) {
    h.tick(f);
    assert.notEqual(f.player.getInterfaceId(), GLIDER_MAP, `turn ${turn}: the delayed map must not open after a new talk`);
    assert.ok(h.shown(f), `turn ${turn}: the new conversation survives`);
  }
});

test("control: before the quest Bleemadge still welcomes the player to Gnome Air", async (t) => {
  const { f, npc } = actor(t, 0);
  const lines = await h.converse(f, () => h.talk(f, npc, TALK_TO));
  assert.ok(lines.some((line) => line.includes("Welcome to Gnome Air!")), JSON.stringify(lines));
});

async function refuseShutdown() {
  const { Server } = require("../dist/Server");
  const saves = require("../dist/game/GameConstants").GameConstants.PLAYER_PERSISTENCE;
  const original = saves.refusedAtShutdown, error = console.error;
  let calls = 0;
  saves.refusedAtShutdown = async () => { calls++; throw new Error("test flush failure"); };
  console.error = (...args) => { if (!String(args[0]).startsWith("[shutdown] Persistence failed")) error(...args); };
  try { await Server.gracefulShutdown("test"); }
  finally { saves.refusedAtShutdown = original; console.error = error; }
  assert.deepEqual([calls, Server.isShuttingDown()], [1, false]);
}

for (const [reason, interrupt] of Object.entries({
  "a refused shutdown": refuseShutdown,
  "departure before logout": player => player.setRemovingNow(),
  "cancelled forced movement": player => {
    player.setForceMovement(new h.core.ForceMovement(player.getLocation().clone(),
      new h.core.Location(1, 0, 0), 0, 150, 1, 819));
    player.setForceMovement(null);
  },
  "a transient prompt": player => {
    const sender = player.getPacketSender();
    sender.sendSubInterface((161 << 16) | 16, 94, 0);
    sender.closeSubInterface((161 << 16) | 16);
  },
})) test("the pending pilot map cannot survive " + reason, async t => {
  const { f, npc } = await toFinalLine(t);
  await f.connection.dispatch([finalContinue(f)]);
  f.connection.processTurnPackets();
  assert.equal(f.player.getInterfaceId(), -1);
  await interrupt(f.player);
  h.ticks(f, 4);
  assert.equal(f.player.getInterfaceId(), -1);
  if (interrupt === refuseShutdown) {
    await h.talk(f, npc, 1);
    assert.equal(f.player.getInterfaceId(), GLIDER_MAP);
  }
});

const pilots = [
  ["Dalbur", 6089, [3284, 3212, 0]],
  ["Errdo", 6091, [2464, 3501, 3]],
  ["Klemfoodle", 6092, [2970, 2973, 0]],
  ["Shoracks", 7198, [2711, 2802, 0]],
  ["Gnormadium", 1359, [2549, 2972, 0]],
];
for (const [name, id, at] of pilots) {
  test(name + " offers a working post-quest flight", async t => {
    const f = h.actor(t, { at: [at[0] - 1, at[1], at[2]], stage: STAGE_COMPLETE,
      done: ["one_small_favour", "monkey_madness_ii"] });
    const sender = f.player.getPacketSender();
    if (name === "Gnormadium" || name === "Shoracks") {
      sender.sendVarbit(9576, 1);
      sender.sendVarbit(9575, name === "Gnormadium" ? 5 : 6);
    }
    const npc = h.spawn(f, id, at);
    npc.getMovementQueue().setBlockMovement(true);
    h.ticks(f, 2);
    const actions = npc.getCurrentDefinition(f.player).getActions();
    const op = actions.indexOf("Talk-to") + 1;
    assert.ok(op);
    const question = name === "Gnormadium" ? "Can I take a flight in the glider?" : "Can you take me on the glider?";
    const lines = await h.converse(f, () => h.talk(f, npc, op), [question]);
    assert.ok(lines.some(line => line.includes(name === "Gnormadium" ? "Sure, go ahead." : "Of course!")), JSON.stringify(lines));
    assert.equal(f.player.getInterfaceId(), GLIDER_MAP);
    const button = name === "Errdo" ? 13 : 4;
    await f.connection.dispatch([{ type: "widget_action", widgetId: (138 << 16) | button, groupId: 138,
      childId: button, buttonNum: 1, slot: -1, itemId: -1 }]);
    h.ticks(f, 6);
    assert.equal(f.player.getLocation().getX(), name === "Errdo" ? 3284 : 2465);
  });
}

for (const interrupt of [false, true]) {
  test("Klemfoodle's post-quest flight checks rum before " + (interrupt ? "a cancelled handoff" : "opening the map"), async t => {
    const f = h.actor(t, { at: [2969, 2973, 0], stage: STAGE_COMPLETE });
    const npc = h.spawn(f, 6092, [2970, 2973, 0]);
    npc.getMovementQueue().setBlockMovement(true);
    const rum = h.core.ItemIdentifiers.KARAMJAN_RUM;
    const inventory = f.player.getInventory();
    inventory.add(new h.core.Item(rum, 1), false);
    h.ticks(f, 2);
    await h.talk(f, npc, npc.getCurrentDefinition(f.player).getActions().indexOf("Talk-to") + 1);
    await h.choose(f, "Can you take me on the glider?");
    await h.continueLine(f);
    assert.match(h.shown(f).text, /Of course!/);
    await h.continueLine(f);
    h.ticks(f, 2);
    assert.match(h.shown(f).text, /rum/);
    assert.equal(inventory.getAmount(rum), 1);
    for (let i = 0; i < 5; i++) await h.continueLine(f);
    assert.match(h.shown(f).text, /optical illusion/);
    assert.equal(inventory.getAmount(rum), 0);
    await f.connection.dispatch([finalContinue(f)]);
    f.connection.processTurnPackets();
    assert.equal(f.player.getInterfaceId(), -1);
    if (interrupt) {
      const queue = f.player.getMovementQueue();
      queue.setBlockMovement(true);
      queue.setBlockMovement(false);
    }
    h.ticks(f, 3);
    assert.equal(f.player.getInterfaceId(), interrupt ? -1 : GLIDER_MAP);
  });
}

for (const type of ["dialogue_continue", "widget_action"]) {
  test(type + " queued before the pilot replies cannot skip the new line", async t => {
    const { f, npc } = actor(t, STAGE_COMPLETE);
    await h.talk(f, npc, TALK_TO);
    await h.choose(f, "Can you take me on the glider?");
    const npcClick = type === "dialogue_continue" ? { type, widgetId: (231 << 16) | 5, childIndex: -1 }
      : { type, widgetId: (231 << 16) | 5, groupId: 231, childId: 5, buttonNum: 1, slot: -1 };
    await f.connection.dispatch([finalContinue(f), npcClick]);
    h.ticks(f, 3);
    assert.equal(h.shown(f)?.text, "Of course!");
    assert.equal(f.player.getInterfaceId(), -1);
    await h.continueLine(f);
    h.ticks(f, 2);
    assert.equal(f.player.getInterfaceId(), GLIDER_MAP);
  });
}

for (const reason of ["force", "leaving", "shutdown", "prompt", "remount"]) {
  test("the pilot reply loses ownership on " + reason, async t => {
    const { f } = await toFinalLine(t);
    const { player } = f, sender = player.getPacketSender();
    const click = finalContinue(f);
    if (reason === "force") {
      player.setForceMovement(new h.core.ForceMovement(player.getLocation().clone(),
        new h.core.Location(1, 0, 0), 0, 150, 1, 819));
      player.setForceMovement(null);
    } else if (reason === "leaving") player.setRemovingNow();
    else if (reason === "shutdown") await refuseShutdown();
    else if (reason === "remount") sender.mountSubInterface((162 << 16) | 568, 231, 0);
    else {
      player.setEnteredAmountAction({ execute() {} });
      sender.sendEnterAmountPrompt("How many?");
      await f.connection.dispatch([{ type: "dialogue_amount", amount: 3 }]);
    }
    await f.connection.dispatch([click]);
    h.ticks(f, 4);
    assert.equal(player.getInterfaceId(), -1);
    if (reason === "remount") assert.ok(sender.isSubInterfaceOpen(231));
  });
}

for (const type of ["dialogue_continue", "widget_action"]) {
  test(type + " from the pilot cannot dismiss another speaker in the same chatbox", async t => {
    const { f, npc } = await toFinalLine(t);
    const { player } = f;
    await f.connection.dispatch([type === "dialogue_continue" ? finalContinue(f) : {
      type, widgetId: (231 << 16) | 5, groupId: 231, childId: 5, buttonNum: 1, slot: -1,
    }]);
    h.PM.emitCustomEvent("npc-dialogue:start", { player, npc, npcId: BLEEMADGE,
      steps: [{ npc: "Another conversation." }, { npc: "Next line." }] });
    f.connection.processTurnPackets();
    h.ticks(f, 2);
    assert.equal(h.shown(f)?.text, "Another conversation.");
    await h.continueLine(f);
    assert.equal(h.shown(f)?.text, "Next line.");
  });
}

for (const type of ["dialogue_continue", "widget_action"]) {
  test(type + " from a replaced 219 menu cannot choose the new pilot offer", async t => {
    const { f, npc } = actor(t, STAGE_COMPLETE);
    await h.talk(f, npc, TALK_TO);
    const packet = { type, widgetId: (219 << 16) | 1, groupId: 219, childId: 1, childIndex: 1, buttonNum: 1, slot: 1 };
    await f.connection.dispatch([packet]);
    const sender = f.player.getPacketSender(), before = sender.getSubInterfaceAt((162 << 16) | 568);
    h.PM.emitNpcInteraction({ player: f.player, npc, npcId: BLEEMADGE, npcIndex: npc.getIndex(), clickType: TALK_TO, handled: false });
    assert.notEqual(sender.getSubInterfaceAt((162 << 16) | 568), before);
    f.connection.processTurnPackets();
    assert.equal(h.shown(f)?.who, "menu");
    await h.choose(f, "Can you take me on the glider?");
    assert.equal(h.shown(f)?.who, "PLAYER");
  });
}

for (const type of ["dialogue_continue", "widget_action"]) {
  for (const active of [true, false]) {
    for (const phase of ["menu", "player reply", "pilot reply", "handoff"]) {
      test(type + " " + phase + " expires on " + (active ? "active" : "released") + " movement lock", async t => {
        const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
        const question = "Can you take me on the glider?";
        for (const [name, id, at] of [["Bleemadge", BLEEMADGE, PILOT_TILE], ...pilots.slice(0, 3)]) {
          const f = h.actor(t, { at: [at[0] - 1, at[1], at[2]], stage: STAGE_COMPLETE });
          const { player } = f, npc = h.spawn(f, id, at);
          npc.getMovementQueue().setBlockMovement(true);
          h.ticks(f, 2);
          const op = npc.getCurrentDefinition(player).getActions().indexOf("Talk-to") + 1;
          await h.talk(f, npc, op);
          if (phase !== "menu") await h.choose(f, question);
          if (phase === "pilot reply" || phase === "handoff") await h.continueLine(f);
          const groupId = phase === "menu" ? 219 : phase === "player reply" ? 217 : 231;
          assert.equal(player.getPacketSender().getChatboxGroupId(), groupId, name);
          const childId = groupId === 219 ? 1 : 5, slot = groupId === 219 ? 1 : -1;
          await f.connection.dispatch([{ type, widgetId: (groupId << 16) | childId, groupId, childId,
            childIndex: slot, slot, buttonNum: 1 }]);
          if (phase === "handoff") f.connection.processTurnPackets();
          const task = runner.run({ player }, [{ wait: 10 }], { busyVarbit: false });
          assert.ok(player.getMovementQueue().isMovementBlocked(), name);
          if (!active) task.finish(false);
          f.connection.processTurnPackets();
          h.ticks(f, 2);
          assert.equal(player.getPacketSender().getChatboxGroupId(), -1, name);
          assert.equal(player.getInterfaceId(), -1, name);
          assert.equal(player.getMovementQueue().isMovementBlocked(), active, name);
          if (active) task.finish(false);
          await h.converse(f, () => h.talk(f, npc, op), [question]);
          assert.equal(player.getInterfaceId(), GLIDER_MAP, name);
        }
      });
    }
  }
}
