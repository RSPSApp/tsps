// Run after `yarn build`: node --test tests/player-sdk-sync.test.cjs
//
// The mirror's scene (plugins/player-sdk/client/mirror/Scene.PlayerSdk.js, decoding with the client's decoders ported in Sync.PlayerSdk.js) against
// the REAL server: real players and NPCs in a real world, the session's real per-tick flush (PlayerSession.flushClient and its
// encoders), and the scene the mirror decodes from those frames has to be what the server holds. Also the tap stream: a tap that
// joins a connected client's session mid-stream is sent a stream of its own, and the connection's frames are untouched.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { BotPlayerSession } = require("../dist/net/BotPlayerSession");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const ClientView = require("../plugins/player-sdk/client/mirror/ClientView.PlayerSdk");
const Scene = require("../plugins/player-sdk/client/mirror/Scene.PlayerSdk");

const AT = { x: 3222, y: 3230 }; // Lumbridge, open ground east of the castle
let core;
let nextName = 1;
const made = [];
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  RegionManager.init();
  RegionManager.loadMapFiles(AT.x, AT.y);
});
after(() => {
  for (const p of made) {
    TaskManager.cancelTasks(p.getIndex());
    if (core.World.getPlayers().get(p.getIndex()) === p) core.World.getPlayers().remove(p);
  }
  PM.emitServerShutdown({});
});

function player(dx, dy = 0, session = new BotPlayerSession()) {
  const p = new Player(session, new core.Location(AT.x + dx, AT.y + dy, 0));
  session.setPlayer?.(p);
  p.setUsername(`Sync${nextName++}`);
  p.setPlayerBot(session instanceof BotPlayerSession);
  p.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(p), true);
  for (let tick = 0; tick < 4 && p.isNeedsPlacement(); tick++) core.World.process();
  p.needsPlacement = false;
  p.setRegistered(true);
  p.setArea(AreaManager.get(p.getLocation()));
  made.push(p);
  return p;
}

const tick = (n = 1) => { for (let i = 0; i < n; i++) core.World.process(); };
const tileOf = (actor) => { const at = actor.getLocation(); return { x: at.getX(), y: at.getY(), z: at.getZ() }; };
const sceneTile = (record) => record && { x: record.x, y: record.y, z: record.z };

test("a watched bot's scene is what the server holds: its own tile, the players and NPCs around it", () => {
  const me = player(0);
  const other = player(2, 1);
  const npc = PM.spawnNpc({ id: 3106, x: AT.x - 2, y: AT.y + 2, z: 0, wanderRadius: 0 }, "PlayerSdkSyncTest"); // a Man
  try {
    const view = ClientView.track(me, core.World);
    const scene = view.scene;
    assert.equal(scene.synced, true, "watching a bot sends its first frames at once");
    assert.deepEqual(sceneTile(scene.players.get(me.getIndex())), tileOf(me), "its own tile");
    tick(2);
    assert.deepEqual(sceneTile(scene.players.get(other.getIndex())), tileOf(other), "a player in view");
    assert.equal(scene.players.get(other.getIndex()).appearance?.name, other.getUsername(), "its appearance block");
    const shown = scene.npcs.get(npc.getIndex());
    assert.ok(shown, "an NPC in view");
    assert.equal(shown.typeId, 3106);
    assert.deepEqual(sceneTile(shown), tileOf(npc));

    // It moves, and the scene follows.
    other.getMovementQueue().reset?.();
    other.moveTo?.(new core.Location(AT.x + 4, AT.y + 1, 0));
    tick(2);
    assert.deepEqual(sceneTile(scene.players.get(other.getIndex())), tileOf(other), "a moved player");

    // An animation, a hitsplat and a health bar are in its update blocks.
    other.performAnimation(new core.Animation(422));
    tick();
    assert.equal(scene.players.get(other.getIndex()).anim?.id, 422);

    // Gone from the world, gone from the scene.
    core.World.getPlayers().remove(other);
    tick(2);
    assert.equal(scene.players.has(other.getIndex()), false);
    PM.removeNpc(npc);
    tick(2);
    assert.equal(scene.npcs.has(npc.getIndex()), false);
  } finally {
    if (npc?.isRegistered?.()) PM.removeNpc(npc);
  }
});

test("the Quest Helper snapshot says who an NPC faces: itself, an NPC in it, and nobody it leaves out", () => {
  const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
  const me = player(0);
  const other = player(2, 1);
  const man = (dx, dy) => PM.spawnNpc({ id: 3106, x: AT.x + dx, y: AT.y + dy, z: 0, wanderRadius: 0 }, "PlayerSdkSyncTest");
  const npc = man(-2, 2), second = man(-3, 2), far = man(-12, 2);
  try {
    ClientView.track(me, core.World);
    const sdk = new PlayerSDK({ core, username: me.getUsername(), owner: me });
    const faces = (target) => {
      npc.setMobileInteraction(target);
      tick(2);
      return sdk.client.read.getQuestHelperSnapshot({ radius: 8 }).npcs.find((n) => n.index === npc.getIndex()).interactingIndex;
    };
    assert.equal(faces(me), 0x10000 + me.getIndex(), "this player, as the bridge encodes one");
    assert.equal(faces(second), second.getIndex(), "an NPC in the snapshot");
    // The bridge refuses the whole snapshot when it names an actor that is not in it.
    assert.equal(faces(other), -1, "the snapshot holds no other player");
    assert.equal(faces(far), -1, "an NPC out of its radius");
    assert.equal(faces(null), -1);
  } finally {
    for (const n of [npc, second, far]) PM.removeNpc(n);
    tick();
  }
});

test("an idle bot is not re-synced every tick; anything that happens near it is sent the tick it happens", () => {
  const me = player(-30, 20);
  const other = player(-28, 20);
  const npc = PM.spawnNpc({ id: 3106, x: AT.x - 32, y: AT.y + 22, z: 0, wanderRadius: 0 }, "PlayerSdkSyncTest");
  try {
    // Counted on the mirror's stream: a second tap added later would get a stream of its own, which is always flushed.
    let syncs = 0;
    me.getSession().addFrameTap((frame) => { if (frame[0] === Scene.OP.PLAYER_SYNC) syncs++; });
    const view = ClientView.track(me, core.World);
    tick(3);
    syncs = 0;
    tick(9);
    // BOT_IDLE_FLUSH_STRIDE (3 by default): nothing moved, so one sync in three ticks.
    assert.ok(syncs <= 4, `an idle bot is synced ${syncs} times in 9 ticks`);
    assert.ok(syncs >= 3, `it is still synced every third tick (${syncs} in 9)`);

    for (let t = 0; t < 3; t++) {
      other.performAnimation(new core.Animation(422 + t));
      tick();
      assert.equal(view.scene.players.get(other.getIndex())?.anim?.id, 422 + t, `a nearby animation is seen at once (tick ${t})`);
    }
    for (let t = 0; t < 3; t++) {
      npc.performAnimation(new core.Animation(423 + t));
      tick();
      assert.equal(view.scene.npcs.get(npc.getIndex())?.anim?.id, 423 + t, `an NPC's animation is seen at once (tick ${t})`);
    }
    other.getMovementQueue().reset?.();
    other.moveTo?.(new core.Location(AT.x - 26, AT.y + 21, 0));
    tick();
    assert.deepEqual(sceneTile(view.scene.players.get(other.getIndex())), tileOf(other), "a nearby player's move is seen at once");
    me.moveTo?.(new core.Location(AT.x - 31, AT.y + 19, 0));
    tick();
    assert.deepEqual(sceneTile(view.scene.players.get(me.getIndex())), tileOf(me), "its own move is seen at once");
  } finally {
    if (npc?.isRegistered?.()) PM.removeNpc(npc);
  }
});

test("an idle bot whose mirror restarted (a stream of its own) is skipped too, and its mirror keeps decoding", () => {
  const failures = [];
  const warn = console.warn;
  console.warn = (...args) => { if (/frame tap failed/.test(String(args[0]))) failures.push(String(args[1]?.message ?? args[1])); else warn(...args); };
  try {
    const me = player(-30, 60);
    const other = player(-28, 60);
    let syncs = 0;
    me.getSession().addFrameTap((frame) => { if (frame[0] === Scene.OP.PLAYER_SYNC) syncs++; });
    const view = ClientView.track(me, core.World);
    tick(3);
    // Its mirror loses its place and asks for a stream of its own (PlayerSession.restartTapStream), as live mirrors sometimes do.
    view.scene.sync = Scene.newScene().sync;
    me.getMovementQueue().reset?.();
    me.getMovementQueue().requestWalk?.(new core.Location(me.getLocation().getX() + 1, me.getLocation().getY(), 0), false);
    tick(4);
    assert.equal(failures.length, 1, "it lost its place once");
    tick(3);
    syncs = 0;
    tick(9);
    assert.ok(syncs <= 4, `an idle bot with its own stream is synced ${syncs} times in 9 ticks`);
    other.performAnimation(new core.Animation(424));
    tick();
    assert.equal(view.scene.players.get(other.getIndex())?.anim?.id, 424, "a nearby animation is seen at once");
    other.getMovementQueue().reset?.();
    other.moveTo?.(new core.Location(AT.x - 27, AT.y + 61, 0));
    tick();
    assert.deepEqual(sceneTile(view.scene.players.get(other.getIndex())), tileOf(other), "a nearby move is seen at once");
    tick(9);
    assert.equal(failures.length, 1, "no more failures on its own stream");
  } finally {
    console.warn = warn;
  }
});

test("an idle bot sees a player swap at once: one leaves and another arrives on the same tick", () => {
  const me = player(-30, 40);
  const leaving = player(-28, 40);
  const arriving = player(-300, 40);
  const view = ClientView.track(me, core.World);
  tick(4);
  for (let t = 0; t < 3; t++) {
    const [gone, come] = t % 2 === 0 ? [leaving, arriving] : [arriving, leaving];
    gone.moveTo?.(new core.Location(AT.x - 300, AT.y + 40 + t, 0));
    come.moveTo?.(new core.Location(AT.x - 28, AT.y + 41 + t, 0));
    tick();
    assert.equal(view.scene.players.has(come.getIndex()), true, `the arrival is in the scene (swap ${t})`);
    assert.equal(view.scene.players.has(gone.getIndex()), false, `the leaver is gone from the scene (swap ${t})`);
  }
});

test("an idle bot sees an NPC swap, an NPC's options and its head icon change at once, wherever they fall in the stride (review #9195)", () => {
  const me = player(-30, 80);
  const view = ClientView.track(me, core.World);
  const spawn = (dy) => PM.spawnNpc({ id: 3106, x: AT.x - 32, y: AT.y + 80 + dy, z: 0, wanderRadius: 0 }, "PlayerSdkSyncTest");
  let npc = spawn(2);
  try {
    tick(4);
    for (let t = 0; t < 3; t++) {
      // One NPC is removed and another arrives on the same tick: as many NPCs in view as before.
      const gone = npc;
      PM.removeNpc(gone);
      npc = spawn(t % 2 === 0 ? 3 : 2);
      tick();
      assert.equal(view.scene.npcs.has(npc.getIndex()), true, `the arrival is in the scene (swap ${t})`);
      if (gone.getIndex() !== npc.getIndex()) assert.equal(view.scene.npcs.has(gone.getIndex()), false, `the removed NPC is gone (swap ${t})`);
      assert.deepEqual(sceneTile(view.scene.npcs.get(npc.getIndex())), tileOf(npc), `the scene has the new NPC's tile (swap ${t})`);
    }
    for (let t = 0; t < 3; t++) {
      const mask = [0x01, 0x1f, 0x03][t];
      npc.setEnabledOps(mask);
      tick();
      assert.equal(view.scene.npcs.get(npc.getIndex())?.enabledOps, mask, `its options change at once (tick ${t})`);
    }
    for (let t = 0; t < 3; t++) {
      const before = JSON.stringify(view.scene.npcs.get(npc.getIndex())?.headIcons ?? null);
      npc.setHeadIcon(t % 2 === 0 ? 1 : 2);
      tick();
      assert.notEqual(JSON.stringify(view.scene.npcs.get(npc.getIndex())?.headIcons ?? null), before, `its head icon changes at once (tick ${t})`);
    }
    for (let t = 0; t < 3; t++) {
      npc.showHeadbar(81, { fill: 10 * (t + 1) });
      tick();
      assert.equal(view.scene.npcs.get(npc.getIndex())?.bars?.get(81)?.to, 10 * (t + 1), `a meter shown over it is seen at once (tick ${t})`);
    }
  } finally {
    if (npc?.isRegistered?.()) PM.removeNpc(npc);
  }
});

test("a dialogue click goes to the chatbox's modal, not to another interface in the chatbox (Tutorial Island's hint, 263)", () => {
  const Messages = require("../plugins/player-sdk/client/write/Messages.PlayerSdk");
  const me = player(-20, -20);
  const view = ClientView.track(me, core.World);
  tick();
  // Tutorial Island keeps its hint box in the chatbox (162:567) under the dialogue (the modal, 162:568).
  me.getPacketSender().sendSubInterface((162 << 16) | 567, 263, 1);
  let picked = null;
  core.MultiChatboxPrompt.showPrompt("PlayerSdkSyncTest", me, "Skip tutorial island?", ["Yes, skip", () => { picked = "yes"; }, "No, continue", () => { picked = "no"; }]);
  tick();
  assert.equal(view.widgets.mounts.get(263)?.targetUid, (162 << 16) | 567, "the hint is mounted first");
  const choose = Messages.chooseDialogueOption(core, me, 0);
  assert.deepEqual(choose, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 }, "option 1 of the prompt");
  assert.equal(Messages.continueDialogue(me).widgetId >>> 16, 219, "a continue goes to the dialogue too");
  assert.equal(core.MultiChatboxPrompt.handleInterfaceActionClick({ player: me, buttonId: choose.widgetId, groupId: choose.widgetId >>> 16, slot: choose.childIndex, action: 0 }), true);
  assert.equal(picked, "yes");
});

test("a loc added near the client is in its scene's locs, and a removed one is noted removed", () => {
  const me = player(10);
  const view = ClientView.track(me, core.World);
  tick();
  const at = new core.Location(AT.x + 11, AT.y + 2, 0);
  const object = new core.GameObject(1276, at, 10, 0, null); // a tree
  core.ObjectManager.register(object, true);
  tick();
  const key = `${at.getX()},${at.getY()},0,${Scene.layerOf(10)}`;
  assert.equal(view.scene.locs.get(key)?.id, 1276);
  core.ObjectManager.deregister(object, true);
  tick();
  assert.equal(view.scene.locs.get(key)?.id, -1);
});

test("a tap that joins a connected client mid-stream gets a stream of its own; the client's frames are unchanged", () => {
  const sent = [];
  const channel = { kind: "websocket", readyState: 1, bufferedAmount: 0, send: (data) => sent.push(data), on() {}, removeAllListeners() {}, disconnect() {} };
  const session = new PlayerSession(channel);
  const me = player(20, 0, session);
  const other = player(22, 0);
  tick(3);
  session.flushPackets();
  const before = sent.length;
  assert.ok(before > 0, "the client is being sent its stream");
  const scene = Scene.newScene();
  session.addFrameTap((frame) => Scene.apply(scene, frame));
  const syncs = () => session.pendingPackets.filter((frame) => frame[0] === Scene.OP.PLAYER_SYNC).length;
  tick();
  assert.equal(syncs(), 1, "the client is sent one player sync a tick, its own; the tap's stream is not queued for it");
  session.flushPackets();
  tick();
  assert.equal(syncs(), 1);
  assert.equal(scene.synced, true);
  assert.deepEqual(sceneTile(scene.players.get(me.getIndex())), tileOf(me));
  assert.deepEqual(sceneTile(scene.players.get(other.getIndex())), tileOf(other));
  session.flushPackets();
  assert.ok(sent.length > before, "the client is still sent its stream");
});

test("a crowd: bots walking about, logging in and out, some tracked late; every tracked bot decodes every frame", () => {
  const failures = [];
  const error = console.error;
  console.error = (...args) => { if (/frame tap failed/.test(String(args[0]))) failures.push(String(args[1]?.message ?? args[1])); else error(...args); };
  try {
    const crowd = Array.from({ length: 12 }, (_, i) => player(40 + (i % 4) * 2, (i >> 2) * 2));
    const far = [player(-400, 200), player(300, -900), player(1000, 400), player(-60, 120)];
    tick(3); // the crowd's main streams run before some are tracked (a plan tracks a bot after it logged in)
    const views = crowd.slice(0, 6).map((p) => ClientView.track(p, core.World));
    tick(2);
    views.push(...crowd.slice(6).map((p) => ClientView.track(p, core.World)));
    for (let t = 0; t < 25; t++) {
      const walker = crowd[t % crowd.length];
      walker.getMovementQueue().reset?.();
      walker.getMovementQueue().requestWalk?.(new core.Location(AT.x + 38 + ((t * 7) % 11), AT.y + ((t * 5) % 9), 0), false);
      if (t === 8) core.World.getPlayers().remove(crowd[11]);
      if (t === 12) crowd.push(player(45, 3));
      // Players far off (other regions, other planes) are in every client's low-resolution list: their region moves are sent too.
      if (t % 5 === 0) far[t % far.length].moveTo?.(new core.Location(3210 + t * 9, 3424 - t * 13, t % 3 === 0 ? 1 : 0));
      tick();
    }
    assert.deepEqual(failures.slice(0, 3), [], `${failures.length} frames failed to decode`);
    for (const [i, view] of views.entries()) {
      const me = crowd[i];
      if (!core.World.getPlayers().get(me.getIndex())) continue;
      assert.deepEqual(sceneTile(view.scene.players.get(me.getIndex())), tileOf(me), `bot ${i}'s own tile`);
    }
  } finally {
    console.error = error;
  }
});

test("a bot whose updates started before its mirror's tap: the mirror is sent a stream of its own and decodes it", () => {
  const failures = [];
  const warn = console.warn;
  console.warn = (...args) => { if (/frame tap failed/.test(String(args[0]))) failures.push(String(args[1]?.message ?? args[1])); else warn(...args); };
  try {
    const me = player(60);
    const other = player(62, 1);
    me.getSession().addFrameTap(() => {}); // something else watches it first: its main stream starts
    tick(3);
    const view = ClientView.track(me, core.World);
    tick(2);
    assert.deepEqual(failures, []);
    assert.deepEqual(sceneTile(view.scene.players.get(me.getIndex())), tileOf(me));
    assert.deepEqual(sceneTile(view.scene.players.get(other.getIndex())), tileOf(other));
  } finally {
    console.warn = warn;
  }
});

test("a mirror that loses its place in the stream starts again from a fresh one, and logs it once", () => {
  const failures = [];
  const warn = console.warn;
  console.warn = (...args) => { if (/frame tap failed/.test(String(args[0]))) failures.push(String(args[1]?.message ?? args[1])); else warn(...args); };
  try {
    const me = player(70);
    const view = ClientView.track(me, core.World);
    tick(2);
    view.scene.sync = Scene.newScene().sync; // its decoders forget where they were: the next sync cannot be read
    // It walks a tile, so the next syncs carry a move the forgotten decoders cannot place (an idle bot is synced every
    // BOT_IDLE_FLUSH_STRIDE ticks, and a sync with nothing in it can happen to decode even from a fresh start).
    me.getMovementQueue().reset?.();
    me.getMovementQueue().requestWalk?.(new core.Location(me.getLocation().getX() + 1, me.getLocation().getY(), 0), false);
    tick(4);
    assert.equal(failures.length, 1, "one failure, logged once");
    assert.deepEqual(sceneTile(view.scene.players.get(me.getIndex())), tileOf(me), "the scene is back");
    tick(3);
    assert.equal(failures.length, 1, "no more failures after the fresh stream");
  } finally {
    console.warn = warn;
  }
});

test("a bot tracked as it logs in, before the world has placed it, decodes its first frames", () => {
  const failures = [];
  const warn = console.warn;
  console.warn = (...args) => { if (/frame tap failed/.test(String(args[0]))) failures.push(String(args[1]?.message ?? args[1])); else warn(...args); };
  try {
    const session = new BotPlayerSession();
    const me = new Player(session, new core.Location(AT.x + 80, AT.y, 0));
    me.setUsername(`Sync${nextName++}`);
    me.setPlayerBot(true);
    me.setAttribute("bot-skip-persistence", true);
    assert.equal(core.World.getPlayers().add(me), true);
    made.push(me);
    const view = ClientView.track(me, core.World); // a plan tracks the bot it just logged in
    tick(4);
    assert.deepEqual(failures, []);
    assert.deepEqual(sceneTile(view.scene.players.get(me.getIndex())), tileOf(me));
  } finally {
    console.warn = warn;
  }
});

test("a bot tracked while a tracked client player is far off and moving decodes its first frames", () => {
  const failures = [];
  const warn = console.warn;
  console.warn = (...args) => { if (/frame tap failed/.test(String(args[0]))) failures.push(String(args[1]?.message ?? args[1])); else warn(...args); };
  try {
    const channel = { kind: "websocket", readyState: 1, bufferedAmount: 0, send: () => {}, on() {}, removeAllListeners() {}, disconnect() {} };
    const session = new PlayerSession(channel);
    const client = player(0, -75, session);
    ClientView.track(client, core.World);
    for (let t = 0; t < 3; t++) { client.moveTo?.(new core.Location(AT.x + t * 3, AT.y - 75 + t, 0)); tick(); session.flushPackets(); }
    const bots = [player(18, 2), player(21, 4)];
    const views = bots.map((bot) => ClientView.track(bot, core.World));
    for (let t = 0; t < 4; t++) {
      client.getMovementQueue().requestWalk?.(new core.Location(AT.x + 10 + t * 2, AT.y - 60 + t * 4, 0), true);
      tick();
      session.flushPackets();
    }
    assert.deepEqual(failures, []);
    for (const [i, view] of views.entries()) assert.deepEqual(sceneTile(view.scene.players.get(bots[i].getIndex())), tileOf(bots[i]));
  } finally {
    console.warn = warn;
  }
});

test("a bot tracked before it has a world slot (a plan's script starts as the bot is spawned) syncs once it gets one", () => {
  const failures = [];
  const warn = console.warn;
  console.warn = (...args) => { if (/frame tap failed/.test(String(args[0]))) failures.push(String(args[1]?.message ?? args[1])); else warn(...args); };
  try {
    const other = player(-40, 2);
    const session = new BotPlayerSession();
    const me = new Player(session, new core.Location(AT.x - 38, AT.y, 0));
    me.setUsername(`Sync${nextName++}`);
    me.setPlayerBot(true);
    me.setAttribute("bot-skip-persistence", true);
    const view = ClientView.track(me, core.World); // no slot yet: nothing may be encoded for it
    assert.equal(core.World.getPlayers().add(me), true);
    made.push(me);
    for (let i = 0; i < 4 && me.isNeedsPlacement(); i++) tick();
    me.needsPlacement = false;
    me.setRegistered(true);
    me.setArea(AreaManager.get(me.getLocation()));
    tick(3);
    assert.deepEqual(failures, []);
    assert.equal(view.scene.localIndex, me.getIndex(), "its sync is for its own slot");
    assert.deepEqual(sceneTile(view.scene.players.get(me.getIndex())), tileOf(me));
    assert.deepEqual(sceneTile(view.scene.players.get(other.getIndex())), tileOf(other), "and it sees the player next to it");
  } finally {
    console.warn = warn;
  }
});

/** Runs `fn` with tap failures collected; returns them. */
function collectTapFailures(fn) {
  const failures = [];
  const warn = console.warn;
  console.warn = (...args) => { if (/frame tap failed/.test(String(args[0]))) failures.push(String(args[1]?.message ?? args[1])); else warn(...args); };
  try { fn(); } finally { console.warn = warn; }
  return failures;
}

test("a watched bot that teleports far away decodes the new scene: its tile, the player there, none from before", () => {
  const near = player(3, 0);
  const me = player(0, 0);
  const view = ClientView.track(me, core.World);
  const far = { x: 3093, y: 3493 }; // Edgeville, a new region and scene
  const there = player(far.x - AT.x + 2, far.y - AT.y);
  const failures = collectTapFailures(() => {
    tick(2);
    assert.deepEqual(sceneTile(view.scene.players.get(near.getIndex())), tileOf(near), "sees the player beside it first");
    me.moveTo(new core.Location(far.x, far.y, 0));
    tick(3);
  });
  assert.deepEqual(failures, []);
  assert.deepEqual(sceneTile(view.scene.players.get(me.getIndex())), tileOf(me));
  assert.deepEqual(sceneTile(view.scene.players.get(there.getIndex())), tileOf(there), "the player at the destination");
  assert.equal(view.scene.players.has(near.getIndex()), false, "the player it left is gone from its scene");
});

test("a watched bot that dies and respawns decodes its respawn tile and keeps decoding", () => {
  const me = player(1, 1);
  const view = ClientView.track(me, core.World);
  const failures = collectTapFailures(() => {
    tick(2);
    me.setHitpoints(0);
    for (let i = 0; i < 12 && tileOf(me).x === AT.x + 1 && tileOf(me).y === AT.y + 1; i++) tick();
    tick(3);
  });
  assert.deepEqual(failures, []);
  assert.notDeepEqual(tileOf(me), { x: AT.x + 1, y: AT.y + 1, z: 0 }, "the death moved it");
  assert.deepEqual(sceneTile(view.scene.players.get(me.getIndex())), tileOf(me));
});

test("a bot that logs out and back in (a new player and session) is mirrored afresh and decodes", () => {
  const first = player(2, 2);
  const firstView = ClientView.track(first, core.World);
  tick(2);
  core.World.getPlayers().remove(first);
  tick(1);
  const again = player(2, 2);
  const view = ClientView.track(again, core.World);
  const failures = collectTapFailures(() => tick(3));
  assert.deepEqual(failures, []);
  assert.notEqual(view, firstView, "a new login is a new client");
  assert.deepEqual(sceneTile(view.scene.players.get(again.getIndex())), tileOf(again));
});

test("a scene's changed locs do not outlive it: the client loads a new scene from the map, so the mirror drops what it was sent", () => {
  const me = player(4, 4);
  const view = ClientView.track(me, core.World);
  const sentLoc = (x, y, id) => ({ getLocation: () => new core.Location(x, y, 0), getId: () => id, getType: () => 10, getFace: () => 0 });
  const far = [{ x: 3093, y: 3493 }, { x: 3222, y: 3230 }, { x: 2964, y: 3378 }]; // Edgeville, Lumbridge, Falador
  const failures = collectTapFailures(() => {
    tick(2);
    for (const [i, at] of far.entries()) {
      me.getPacketSender().sendObject(sentLoc(me.getLocation().getX() + 1, me.getLocation().getY() + 1, 1276));
      tick(1);
      const mine = () => [...view.scene.locs.values()].filter((loc) => loc.id === 1276);
      assert.equal(mine().length, 1, `the loc it was sent is in its scene (${i})`);
      me.moveTo(new core.Location(at.x, at.y, 0));
      tick(3);
      // What is left was sent for the new scene (a world change there, re-sent on the region change), never the old scene's.
      assert.deepEqual(mine(), [], `the scene it left took its locs with it (${i})`);
      assert.ok(view.scene.locs.size < 50, "only the new scene's changes are kept");
    }
  });
  assert.deepEqual(failures, []);
});

test("routes are planned on the client's map: the world's changes in its scene, the cache map beyond it", () => {
  const { GameObject } = require("../dist/game/entity/impl/object/GameObject");
  const { ObjectManager } = require("../dist/game/entity/impl/object/ObjectManager");
  const { flagsFor } = require("../plugins/player-sdk/client/mirror/ClientCollision.PlayerSdk");
  const me = player(5, 5);
  ClientView.track(me, core.World);
  tick(2);
  const far = { x: 3087, y: 3487 }; // Edgeville: never in a Lumbridge scene
  RegionManager.loadMapFiles(far.x, far.y);
  const open = (x, y) => RegionManager.getClipping(x, y, 0, null) === 0;
  const near = { x: AT.x - 4, y: AT.y - 4 };
  assert.ok(open(near.x, near.y) && open(far.x, far.y), "both tiles are open floor on the map");
  const placed = [near, far].map(({ x, y }) => new GameObject(1276, new core.Location(x, y, 0), 10, 0, null)); // a tree
  for (const object of placed) ObjectManager.register(object, true);
  try {
    tick(1);
    assert.ok(!open(near.x, near.y) && !open(far.x, far.y), "the server's live clipping has both");
    const flags = flagsFor(me);
    assert.notEqual(flags(near.x, near.y, 0), 0, "in its scene the client was sent the tree");
    assert.equal(flags(far.x, far.y, 0), 0, "out of its scene the client has only the cache map");
    assert.equal(RegionManager.getMapClipping(far.x, far.y, 0), 0, "the cache map has no tree there");
    assert.equal(RegionManager.getMapClipping(near.x, near.y, 0), 0);
  } finally {
    for (const object of placed) ObjectManager.deregister(object, true);
  }
  tick(1);
  assert.ok(open(near.x, near.y) && open(far.x, far.y), "and the trees are gone again");
});

// Inside its scene a client's collision is the map with the loc frames it was sent laid over it (ClientWorld's locsAround),
// not the server's shared clipping: an object hidden for one player is gone from that player's routes only, and an object shown
// only to its owner is in the owner's routes only. The server paths every walk click, for a bot as for a player, on the same
// collision: a player's walk clip area has the objects hidden from or shown to them alone (RegionManager.playerObjectLayer).
const SOLID = 0x100;
const walkClip = (p, x, y) => RegionManager.getClipping(x, y, 0, p.getWalkClipArea());
function solidMapObjectNear(x0, y0) {
  const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
  for (let r = 1; r < 12; r++) {
    for (let x = x0 - r; x <= x0 + r; x++) {
      for (let y = y0 - r; y <= y0 + r; y++) {
        for (const object of MapObjects.mapObjects.get(MapObjects.getHash(x, y, 0)) ?? []) {
          const def = object.getDefinition?.();
          const at = object.getLocation();
          if (at.getX() !== x || at.getY() !== y || object.getType() !== 10 || !object.isBaseMap?.() || object.getPrivateArea()) continue;
          if (def?.getSizeX() !== 1 || def?.getSizeY() !== 1 || !def.isSolid()) continue;
          if (RegionManager.getMapClipping(x, y, 0) & SOLID) return object;
        }
      }
    }
  }
  return null;
}

test("a map object hidden for one player is gone from that player's routes only", () => {
  const { ObjectManager } = require("../dist/game/entity/impl/object/ObjectManager");
  const { flagsFor } = require("../plugins/player-sdk/client/mirror/ClientCollision.PlayerSdk");
  const me = player(1, -3);
  const other = player(-1, -3);
  ClientView.track(me, core.World);
  ClientView.track(other, core.World);
  tick(2);
  const object = solidMapObjectNear(AT.x, AT.y);
  assert.ok(object, "a solid 1x1 map object near Lumbridge castle");
  const x = object.getLocation().getX();
  const y = object.getLocation().getY();
  assert.ok(ObjectManager.hideMapObjectFor(me, object.getId(), object.getLocation()));
  try {
    tick(1);
    assert.ok(RegionManager.getClipping(x, y, 0, null) & SOLID, "the shared clipping keeps it, for everyone else");
    assert.equal(flagsFor(me)(x, y, 0) & SOLID, 0, "the player it was hidden for: its client has no object there");
    assert.equal(walkClip(me, x, y) & SOLID, 0, "and the server walks them through it, as their client draws it");
    assert.ok(flagsFor(other)(x, y, 0) & SOLID, "everyone else still has it");
    assert.ok(walkClip(other, x, y) & SOLID, "and the server still blocks everyone else");
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
      assert.equal(walkClip(me, x + dx, y + dy), flagsFor(me)(x + dx, y + dy, 0), `server and client agree at ${x + dx},${y + dy}`);
    }
  } finally {
    ObjectManager.showMapObjectFor(me, object.getId(), object.getLocation());
  }
  tick(1);
  assert.ok(flagsFor(me)(x, y, 0) & SOLID, "shown again, it is in the route again");
  assert.ok(walkClip(me, x, y) & SOLID, "and the server blocks it again");
});

test("an object shown only to its owner is in the owner's routes only", () => {
  const { GameObject } = require("../dist/game/entity/impl/object/GameObject");
  const { ObjectManager } = require("../dist/game/entity/impl/object/ObjectManager");
  const { flagsFor } = require("../plugins/player-sdk/client/mirror/ClientCollision.PlayerSdk");
  const me = player(2, -5);
  const other = player(-2, -5);
  ClientView.track(me, core.World);
  ClientView.track(other, core.World);
  tick(2);
  const at = { x: AT.x - 4, y: AT.y - 4 };
  assert.equal(RegionManager.getMapClipping(at.x, at.y, 0), 0, "open floor on the map");
  const tree = new GameObject(1276, new core.Location(at.x, at.y, 0), 10, 0, null).setOwner(me);
  ObjectManager.register(tree, true);
  try {
    tick(1);
    assert.ok(flagsFor(me)(at.x, at.y, 0) & SOLID, "the owner's client was sent it");
    assert.ok(walkClip(me, at.x, at.y) & SOLID, "and the server blocks the owner on it, as their client does");
    assert.equal(flagsFor(other)(at.x, at.y, 0) & SOLID, 0, "nobody else's client was");
    assert.equal(walkClip(other, at.x, at.y) & SOLID, 0, "and the server lets everyone else through");
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
      assert.equal(walkClip(me, at.x + dx, at.y + dy), flagsFor(me)(at.x + dx, at.y + dy, 0), `server and client agree at ${at.x + dx},${at.y + dy}`);
    }
  } finally {
    ObjectManager.deregister(tree, true);
  }
  tick(1);
  assert.equal(flagsFor(me)(at.x, at.y, 0) & SOLID, 0, "removed, it is out of the owner's route again");
  assert.equal(walkClip(me, at.x, at.y) & SOLID, 0, "and the server's");
});

test("an owner's object takes the place of the map's on the same tile, for the owner only, on the server as on the client", () => {
  const { GameObject } = require("../dist/game/entity/impl/object/GameObject");
  const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
  const { ObjectManager } = require("../dist/game/entity/impl/object/ObjectManager");
  const { flagsFor } = require("../plugins/player-sdk/client/mirror/ClientCollision.PlayerSdk");
  const me = player(1, -3);
  const other = player(-1, -3);
  ClientView.track(me, core.World);
  ClientView.track(other, core.World);
  tick(2);
  const closed = solidMapObjectNear(AT.x, AT.y);
  const x = closed.getLocation().getX();
  const y = closed.getLocation().getY();
  let openId = 1;
  while (!ObjectDefinition.forId(openId) || ObjectDefinition.forId(openId).isSolid()) openId++;
  const opened = new GameObject(openId, closed.getLocation().clone(), closed.getType(), closed.getFace(), null).setOwner(me);
  ObjectManager.register(opened, true);
  try {
    tick(1);
    assert.equal(flagsFor(me)(x, y, 0) & SOLID, 0, "the owner's client has the open one in its place");
    assert.equal(walkClip(me, x, y) & SOLID, 0, "and the server lets the owner through");
    assert.ok(walkClip(other, x, y) & SOLID, "everyone else still meets the closed one");
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
      assert.equal(walkClip(me, x + dx, y + dy), flagsFor(me)(x + dx, y + dy, 0), `server and client agree at ${x + dx},${y + dy}`);
    }
  } finally {
    ObjectManager.deregister(opened, true);
  }
});

test("in an instance the route's collision is the instance's as its client builds it: the template, turned, and the locs it was sent", () => {
  const { GameObject } = require("../dist/game/entity/impl/object/GameObject");
  const { ObjectManager } = require("../dist/game/entity/impl/object/ObjectManager");
  const { TemplatedInstanceArea } = require("../dist/game/model/areas/impl/TemplatedInstanceArea");
  const { flagsFor } = require("../plugins/player-sdk/client/mirror/ClientCollision.PlayerSdk");
  const SIZE = 4; // chunks
  const area = new TemplatedInstanceArea(SIZE, SIZE);
  // Lumbridge castle's chunks, some turned, so the palette's rotation is part of the check.
  for (let x = 0; x < SIZE; x++) {
    for (let y = 0; y < SIZE; y++) area.setChunk(0, x, y, { sourceChunkX: (3208 >> 3) + x, sourceChunkY: (3208 >> 3) + y, sourcePlane: 0, rotation: (x + y) & 3 });
  }
  const me = player(0, 0);
  // A template loc whose turned anchor falls just outside the instance still covers instance tiles: the client keeps it (client
  // SceneBuilder: its scene bounds it, not the instance) and clips them, and so must the server's instance, or a player walks
  // through a tree they see. Every tile, those included, must agree.
  let spilled = 0;
  const differences = (flags) => {
    const out = [];
    for (let x = 0; x < SIZE * 8; x++) {
      for (let y = 0; y < SIZE * 8; y++) {
        const at = area.tile(x, y, 0);
        const want = area.getClip(at);
        const got = flags(at.getX(), at.getY(), 0);
        if ((want & 0x2401ff) !== (got & 0x2401ff)) out.push(`(${x},${y}) instance ${want.toString(16)} route ${got.toString(16)}`);
      }
    }
    return out;
  };
  let spawned = null;
  try {
    me.setLocation(area.tile(16, 16, 0));
    me.setArea(area);
    ClientView.track(me, core.World);
    tick(3);
    const scene = ClientView.track(me, core.World).scene;
    assert.ok(scene.region?.instance, "the client was sent a palette scene");
    const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
    Scene.paletteLocsAt(scene.region, 0, 0, 0);
    for (const locs of scene.region.placed.values()) {
      for (const loc of locs) {
        const lx = loc.x - area.getBaseX();
        const ly = loc.y - area.getBaseY();
        if (loc.z !== 0 || (lx >= 0 && ly >= 0 && lx < SIZE * 8 && ly < SIZE * 8)) continue;
        const def = ObjectDefinition.forId(loc.id);
        const [w, h] = loc.face & 1 ? [def.getSizeY(), def.getSizeX()] : [def.getSizeX(), def.getSizeY()];
        if (loc.type === 10 && def.isSolid() && lx + w > 0 && ly + h > 0 && lx < SIZE * 8 && ly < SIZE * 8) {
          const inside = area.tile(Math.max(lx, 0), Math.max(ly, 0), 0);
          assert.notEqual(flagsFor(me)(inside.getX(), inside.getY(), 0) & 0x100, 0, `the route keeps ${def.getName()} spilling in from outside, as the client does`);
          assert.notEqual(area.getClip(inside) & 0x100, 0, `and the server's instance clips it too`);
          assert.ok(area.getTemplateObjects(new core.Location(loc.x, loc.y, 0)).some((object) => object.getId() === loc.id), "and finds it at its anchor");
          spilled++;
        }
      }
    }
    assert.ok(spilled > 0, "this palette has a loc spilling in from outside (the case under test)");
    assert.deepEqual(differences(flagsFor(me)).slice(0, 5), [], "every tile of the instance, before anything spawns");
    let open = null;
    for (let x = 4; x < SIZE * 8 - 4 && !open; x++) for (let y = 4; y < SIZE * 8 - 4 && !open; y++) if (area.getClip(area.tile(x, y, 0)) === 0) open = [x, y];
    assert.ok(open, "an open tile in the instance");
    spawned = new GameObject(1276, area.tile(open[0], open[1], 0), 10, 0, area); // a tree, spawned in the instance
    ObjectManager.register(spawned, true);
    tick(1);
    assert.notEqual(area.getClip(area.tile(open[0], open[1], 0)) & 0x100, 0, "the instance clips the spawned tree");
    assert.deepEqual(differences(flagsFor(me)).slice(0, 5), [], "and so does the route, from the loc frame its client was sent");
  } finally {
    if (spawned) ObjectManager.deregister(spawned, true);
    me.setLocation(new core.Location(AT.x, AT.y, 0));
    me.setArea(AreaManager.get(me.getLocation()));
    tick(2);
    area.destroy();
  }
});

test("in an instance that is one straight copy of the map, routes go on past the scene over that map; in a patchwork they stop there", () => {
  const { TemplatedInstanceArea } = require("../dist/game/model/areas/impl/TemplatedInstanceArea");
  const { flagsFor, sceneBase } = require("../plugins/player-sdk/client/mirror/ClientCollision.PlayerSdk");
  const SIZE = 6; // chunks
  const SCENE = 104;
  const from = { x: 3200, y: 3200 };
  const beyond = (turned) => {
    const area = new TemplatedInstanceArea(SIZE, SIZE);
    for (let x = 0; x < SIZE; x++) {
      for (let y = 0; y < SIZE; y++) area.setChunk(0, x, y, { sourceChunkX: (from.x >> 3) + x, sourceChunkY: (from.y >> 3) + y, sourcePlane: 0, rotation: turned && x === 0 && y === 0 ? 1 : 0 });
    }
    const me = player(0, 0);
    try {
      me.setLocation(area.tile(24, 24, 0));
      me.setArea(area);
      ClientView.track(me, core.World);
      tick(3);
      const flags = flagsFor(me);
      const { baseX, baseY } = sceneBase(me);
      const shift = { x: area.getBaseX() - from.x, y: area.getBaseY() - from.y };
      let same = 0;
      let all = 0;
      for (let y = baseY; y < baseY + SCENE; y++) {
        const x = baseX - 1;
        all++;
        if (flags(x, y, 0) === RegionManager.getMapClipping(x - shift.x, y - shift.y, 0)) same++;
      }
      return { same, all };
    } finally {
      me.setLocation(new core.Location(AT.x, AT.y, 0));
      me.setArea(AreaManager.get(me.getLocation()));
      tick(2);
      area.destroy();
    }
  };
  const straight = beyond(false);
  assert.equal(straight.same, straight.all, "the map goes on");
  const patchwork = beyond(true);
  assert.ok(patchwork.same < patchwork.all, "nothing is known past a patchwork's scene");
});

test("the map-only clipping is right across a region edge: an object spanning two regions moves no flag onto the wrapped tile", () => {
  const { GameObject } = require("../dist/game/entity/impl/object/GameObject");
  const { ObjectManager } = require("../dist/game/entity/impl/object/ObjectManager");
  const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
  const live = (x, y) => RegionManager.getClipping(x, y, 0, null);
  let id = -1; // a solid object two tiles wide, one deep
  for (let candidate = 1; candidate < 60000 && id < 0; candidate++) {
    const def = ObjectDefinition.forId(candidate);
    if (def?.getSizeX?.() === 2 && def.getSizeY?.() === 1 && def.isSolid?.()) id = candidate;
  }
  assert.ok(id > 0, "the cache has a solid 2x1 object");
  // x 3199 is the last column of region 49, 3200 the first of region 50; region-local keys wrap 3200 onto 3136.
  for (const x of [3136, 3199, 3200]) RegionManager.loadMapFiles(x, AT.y);
  let y = -1;
  for (let at = AT.y - 40; at <= AT.y + 40 && y < 0; at++) if (live(3199, at) === 0 && live(3200, at) === 0 && live(3136, at) !== 0) y = at;
  assert.ok(y > 0, "a row with open floor across the edge and a clipped twin tile");
  const twin = live(3136, y);
  assert.equal(RegionManager.getMapClipping(3200, y, 0), 0);
  const object = new GameObject(id, new core.Location(3199, y, 0), 10, 0, null);
  ObjectManager.register(object, true);
  try {
    tick(1);
    assert.notEqual(live(3200, y), 0, "the object's second tile is in region 50");
    assert.equal(RegionManager.getMapClipping(3200, y, 0), 0, "the cache map has nothing on the spill tile");
    assert.equal(RegionManager.getMapClipping(3199, y, 0), 0, "nor on the object's own tile");
    assert.equal(RegionManager.getMapClipping(3136, y, 0), twin, "the wrapped tile keeps its own clipping");
  } finally {
    ObjectManager.deregister(object, true);
  }
  tick(1);
});

test("across the y edge too, with the object turned, and after it is gone: the map view keeps every tile's own flags", () => {
  const { GameObject } = require("../dist/game/entity/impl/object/GameObject");
  const { ObjectManager } = require("../dist/game/entity/impl/object/ObjectManager");
  const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
  const live = (x, y) => RegionManager.getClipping(x, y, 0, null);
  let id = -1;
  for (let candidate = 1; candidate < 60000 && id < 0; candidate++) {
    const def = ObjectDefinition.forId(candidate);
    if (def?.getSizeX?.() === 2 && def.getSizeY?.() === 1 && def.isSolid?.()) id = candidate;
  }
  // Turned (face 1) the object is one wide and two deep: at y 3199 it covers 3199 and 3200, across the edge of map squares;
  // y 3200 wraps onto 3136 in region-local keys.
  for (const y of [3136, 3199, 3200]) RegionManager.loadMapFiles(AT.x, y);
  let x = -1;
  for (let at = AT.x - 40; at <= AT.x + 40 && x < 0; at++) if (live(at, 3199) === 0 && live(at, 3200) === 0 && live(at, 3136) !== 0) x = at;
  assert.ok(x > 0, "a column with open floor across the edge and a clipped twin tile");
  const before = [3136, 3199, 3200].map((y) => RegionManager.getMapClipping(x, y, 0));
  const object = new GameObject(id, new core.Location(x, 3199, 0), 10, 1, null);
  ObjectManager.register(object, true);
  try {
    tick(1);
    assert.notEqual(live(x, 3200), 0, "the turned object covers the tile across the edge");
    assert.deepEqual([3136, 3199, 3200].map((y) => RegionManager.getMapClipping(x, y, 0)), before, "the map view of all three is unchanged");
  } finally {
    ObjectManager.deregister(object, true);
  }
  tick(1);
  assert.deepEqual([3136, 3199, 3200].map((y) => RegionManager.getMapClipping(x, y, 0)), before, "and after it is gone");
  assert.deepEqual([3136, 3199, 3200].map((y) => live(x, y)), before, "the live clipping is back to the map");
});

test("chat a client is sent as a raw frame reaches the mirror: friends chat, clan and private lines content sends past the sender", () => {
  const { encodeChatMessage } = require("../dist/net/protocol/ClientProtocol");
  const me = player(6, 6);
  const view = ClientView.track(me, core.World);
  tick(1);
  const before = view.chat.length;
  me.getSession().sendClientPacket(encodeChatMessage("channel", "meet at the bank", "Leader", "Bots", 12, 9));
  me.getSession().sendClientPacket(encodeChatMessage("clan", "go north", "Leader", "Clan", 12, 11));
  me.getSession().sendClientPacket(encodeChatMessage("private_in", "hi there", "Friend", "", 7, 3));
  me.getPacketSender().sendMessage("Welcome to the game.");
  const lines = view.chat.slice(before).map(({ type, from, channel, text }) => ({ type, from, channel, text }));
  assert.deepEqual(lines, [
    { type: "channel", from: "Leader", channel: "Bots", text: "meet at the bank" },
    { type: "clan", from: "Leader", channel: "Clan", text: "go north" },
    { type: "private", from: "Friend", channel: undefined, text: "hi there" },
    { type: "game", from: null, channel: undefined, text: "Welcome to the game." },
  ], "each line once: a raw frame decoded, a sender's line recorded once (not again from its frame)");
});

test("another meter over an NPC than its health is read apart from it", () => {
  const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
  const me = player(0);
  const npc = PM.spawnNpc({ id: 3106, x: AT.x - 2, y: AT.y + 2, z: 0, wanderRadius: 0 }, "PlayerSdkSyncTest");
  try {
    ClientView.track(me, core.World);
    const sdk = new PlayerSDK({ core, username: me.getUsername(), owner: me });
    tick(2);
    const most = npc.getHitpoints();
    npc.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(Math.floor(most / 2), core.HitMask.RED)]);
    tick(2);
    const seen = () => sdk.client.read.getNearbyNpcs({ radius: 10 }).find(({ index }) => index === npc.getIndex());
    const health = seen().hitpoints;
    assert.ok(health < most && health > 0, `its health after a hit: ${health}`);
    npc.showHeadbar(81, { fill: 100 });
    tick(2);
    assert.equal(seen().hitpoints, health, "a countdown is not its health");
    assert.equal(seen().bars.find(({ id }) => id === 81)?.percent, 100);
  } finally {
    PM.removeNpc(npc);
  }
});

test("a meter is read as the client draws it: filling evenly, then gone; and it is no hitpoints before the first hit either", () => {
  const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
  const me = player(0);
  const npc = PM.spawnNpc({ id: 3106, x: AT.x - 2, y: AT.y + 2, z: 0, wanderRadius: 0 }, "PlayerSdkSyncTest");
  try {
    const { scene } = ClientView.track(me, core.World);
    scene.healthBarOf.clear(); // nobody has hit one yet
    const sdk = new PlayerSDK({ core, username: me.getUsername(), owner: me });
    tick(2);
    const seen = () => sdk.client.read.getNearbyNpcs({ radius: 10 }).find(({ index }) => index === npc.getIndex());
    const charge = () => seen().bars.find(({ id }) => id === 81)?.percent;
    const most = npc.getHitpoints();
    // The Doom of Mokhaiotl's charge: 0 to 100% in 390 client cycles, 13 ticks.
    npc.showHeadbar(81, { fill: 0, endFill: 100, duration: 390 });
    const percents = [];
    for (let t = 0; t < 20; t++) {
      tick();
      percents.push(charge());
      assert.deepEqual([seen().hitpoints, seen().dying ?? false], [most, false], `unhurt (tick ${t})`);
    }
    const first = percents.indexOf(0);
    assert.ok(first === 0 || first === 1, JSON.stringify(percents));
    assert.deepEqual(percents.slice(first, first + 14), Array.from({ length: 14 }, (_, t) => Math.round((100 * t) / 13)));
    assert.equal(percents.at(-1), undefined, "gone soon after it is full");
  } finally {
    PM.removeNpc(npc);
  }
});

test("a projectile says whom it flies at: a player, an NPC, or nobody for a tile", () => {
  const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
  const me = player(0);
  const other = player(1);
  const npc = PM.spawnNpc({ id: 3106, x: AT.x - 2, y: AT.y + 2, z: 0, wanderRadius: 0 }, "PlayerSdkSyncTest");
  try {
    ClientView.track(me, core.World);
    const sdk = new PlayerSDK({ core, username: me.getUsername(), owner: me });
    tick(2);
    const byIndex = (actor, sign) => sign * (actor.getIndex() + 1);
    for (const at of [other, npc, byIndex(other, -1), byIndex(npc, 1), null]) me.getPacketSender().sendProjectile(me.getLocation(), npc.getLocation(), 0, 60, 27, 40, 30, at, 0);
    const [player1, npc1, player2, npc2, tile] = sdk.client.read.getProjectiles().slice(-5).map(({ target }) => target);
    assert.deepEqual([player1, player2], Array(2).fill({ index: other.getIndex(), player: true }));
    assert.deepEqual([npc1, npc2], Array(2).fill({ index: npc.getIndex(), player: false }));
    assert.equal(tile, null);
  } finally {
    PM.removeNpc(npc);
  }
});

test("a graphic drawn on another player is read with them", () => {
  const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
  const { Graphic } = require("../dist/game/model/Graphic");
  const me = player(0);
  const other = player(1);
  ClientView.track(me, core.World);
  const sdk = new PlayerSDK({ core, username: me.getUsername(), owner: me });
  tick(2);
  other.performGraphic(new Graphic(369));
  tick(1);
  const seen = sdk.client.read.getNearbyPlayers({ radius: 10 }).find(({ index }) => index === other.getIndex());
  assert.ok(seen.graphics.some(({ id }) => id === 369), JSON.stringify(seen.graphics));
});

test("a gate in an instance is a door to that player's routes while their client has it, and none once it was taken away", () => {
  const { TemplatedInstanceArea } = require("../dist/game/model/areas/impl/TemplatedInstanceArea");
  const { GameObject } = require("../dist/game/entity/impl/object/GameObject");
  const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
  const SIZE = 8; // chunks
  const from = { x: 3200, y: 3264 }; // the farms north-east of Lumbridge
  const area = new TemplatedInstanceArea(SIZE, SIZE);
  for (let x = 0; x < SIZE; x++) {
    for (let y = 0; y < SIZE; y++) area.setChunk(0, x, y, { sourceChunkX: (from.x >> 3) + x, sourceChunkY: (from.y >> 3) + y, sourcePlane: 0, rotation: 0 });
  }
  const me = player(0, 0);
  try {
    me.setLocation(area.tile(32, 32, 0));
    me.setArea(area);
    ClientView.track(me, core.World);
    const sdk = new PlayerSDK({ core, username: me.getUsername(), owner: me });
    tick(3);
    const gates = [];
    for (let x = 0; x < SIZE * 8; x++) {
      for (let y = 0; y < SIZE * 8; y++) {
        const at = area.tile(x, y, 0);
        gates.push(...sdk._doorsAt(me, at.getX(), at.getY(), 0).filter(({ name, option }) => name === "Gate" && option === "Open"));
      }
    }
    assert.ok(gates.length, "the copied map's gates");
    const [gate] = gates;
    const loc = RegionManager.mapObjectsAt(gate.x - area.getBaseX() + from.x, gate.y - area.getBaseY() + from.y, 0).find((object) => object.getId() === gate.id);
    me.getPacketSender().sendObjectRemoval(new GameObject(gate.id, new core.Location(gate.x, gate.y, 0), loc.getType(), loc.getFace(), area));
    tick(1);
    assert.deepEqual(sdk._doorsAt(me, gate.x, gate.y, 0), [], "the client has no gate there any more");
  } finally {
    me.setLocation(new core.Location(AT.x, AT.y, 0));
    me.setArea(AreaManager.get(me.getLocation()));
    tick(2);
    area.destroy();
  }
});

test("in a private area drawn from the map the scene moves with the player, with no rebuild sent", () => {
  const { PrivateArea } = require("../dist/game/model/areas/impl/PrivateArea");
  const { sceneBase } = require("../plugins/player-sdk/client/mirror/ClientCollision.PlayerSdk");
  const { Boundary } = require("../dist/game/model/Boundary");
  const area = new (class extends PrivateArea {})([new Boundary(AT.x - 64, AT.x + 128, AT.y - 64, AT.y + 64, 0)]);
  const me = player(0, 0);
  try {
    ClientView.track(me, core.World);
    tick(2);
    me.setArea(area);
    tick(1);
    const before = sceneBase(me);
    me.setLocation(new core.Location(AT.x + 48, AT.y, 0));
    tick(2);
    const { scene } = ClientView.track(me, core.World);
    assert.notEqual(scene.baseX, before.baseX, "the scene moved");
    assert.deepEqual(sceneBase(me), { baseX: scene.baseX, baseY: scene.baseY });
  } finally {
    me.setLocation(new core.Location(AT.x, AT.y, 0));
    me.setArea(AreaManager.get(me.getLocation()));
    tick(2);
  }
});
