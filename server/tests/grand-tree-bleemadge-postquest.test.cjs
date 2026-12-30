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
before(() => h.setup([[2849, 3498]], { definitions: true }));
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
