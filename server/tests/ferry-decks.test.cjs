const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const Common = require("../plugins/world/ferries/Common.Ferries");


const FADE = (161 << 16) | 1;
h.tick = h.worldTick;
before(() => h.setup([[2772, 3229], [2919, 3225], [2678, 3275], [3054, 3246], [1825, 3690], [3222, 3218]], { definitions: true }));
after(() => h.teardown());

const where = ({ player }) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const overlay = ({ player }) => player.getPacketSender().getSubInterfaceAt(FADE);
const { encodePlaySong, SONG_NO_FADES, encodePlayJingle, encodeVarbit } = require("../dist/net/protocol/ClientProtocol");
const BUSY = 12393;
function record(f) {
  const session = f.player.getSession(), write = session.sendClientPacket.bind(session);
  const frames = [];
  session.sendClientPacket = (frame, ...rest) => {
    frames.push([f.tick, Buffer.from(frame)]);
    return write(frame, ...rest);
  };
  return frame => frames.filter(([, sent]) => sent.equals(frame)).map(([tick]) => tick);
}

function free(f) {
  assert.equal(Common.travelling(f.player), false);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.player.isUntargetable(), false);
  assert.equal(overlay(f), undefined);
  assert.equal(f.player.getPacketSender().getVarbit(BUSY), 0);
}
const away = () => new h.core.Location(3222, 3218, 0);

const Voyages = require("../plugins/world/ferries/Voyages.Ferries");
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

const routes = [
  ["kourend-sarim", [1825, 3690, 0], [3055, 3242, 1]],
  ["kourend-landsend", [3054, 3246, 0], [1504, 3395, 1]],
  ["barnaby-ardougne", [2772, 3229, 0], [2683, 3263, 1]],
  ["barnaby-ardougne", [2919, 3225, 0], [2683, 3263, 1]],
  ["barnaby-brimhaven", [2678, 3275, 0], [2775, 3233, 1]],
  ["kourend-piscarilius", [3054, 3246, 0], [1824, 3695, 1]],
];

function traveller(t, at) {
  const f = h.actor(t, { at, done: [] });
  h.ticks(f, 2);
  return f;
}

for (const [route, at, deck] of routes) {
  const label = route + " from " + at.join(",");
  test(label + " holds busy from +1 and lands once at +3", async t => {
    const f = traveller(t, at), sent = record(f);
    assert.ok(Voyages.travel(f.player, route));
    assert.equal(Voyages.travel(f.player, route), false);
    const start = f.tick;
    h.ticks(f, 2);
    assert.deepEqual(where(f), at);
    assert.deepEqual(sent(encodeVarbit(BUSY, 1)), [start + 1]);
    h.tick(f);
    assert.deepEqual(where(f), deck);
    assert.equal(f.messages.filter(m => m.tick === start + 3 && m.text.startsWith("You board the ship")).length, 1);
    h.ticks(f, 6);
    assert.deepEqual(sent(encodeVarbit(BUSY, 0)), [start + 4]);
    free(f);
  });

  test(label + " releases its own busy write after every non-busy teleport", t => {
    for (const type of ["ANCIENT", "LUNAR", "ARCEUUS", "LEVER", "LADDER_UP", "PURO_PURO"]) {
      const f = traveller(t, at);
      assert.ok(Voyages.travel(f.player, route));
      h.tick(f);
      assert.equal(f.player.getPacketSender().getVarbit(BUSY), 1);
      h.core.TeleportHandler.teleport(f.player, away(), h.core.TeleportType[type], false);
      h.ticks(f, 14);
      assert.deepEqual(where(f), [3222, 3218, 0], type);
      free(f);
    }
  });

  test(label + " respects the next movement, busy, fade and boss bar owners", t => {
    for (const busyVarbit of [false, true]) {
      const f = traveller(t, at), player = f.player, out = player.getPacketSender();
      assert.ok(Voyages.travel(player, route));
      h.ticks(f, 3);
      const minimap = h.core.CacheDefinitions.getVarbitId("minimap_state");
      out.sendVarbit(minimap, 2);
      const writes = out.getMinimapStateWrites();
      const foreign = out.mountSubInterface(FADE, 174, 1);
      h.PM.emitCustomEvent("boss-hud:show", { player, npcId: 2215, current: 33, maximum: 255 });
      runner.run({ player }, [{ wait: 10 }], { busyVarbit });
      h.ticks(f, 6);
      assert.ok(runner.isBusy(player));
      assert.equal(player.getMovementQueue().isMovementBlocked(), true);
      assert.equal(out.getVarbit(BUSY), 1);
      assert.equal(out.getVarbit(6099), 33);
      assert.ok(overlay(f) === foreign);
      assert.equal(out.getMinimapStateWrites(), writes);
      assert.equal(out.getVarbit(minimap), 2);
      h.ticks(f, 12);
      assert.equal(out.getVarbit(BUSY), 0);
    }
  });

  test(label + " settles on real logout and a cancelled shutdown", async t => {
    for (const offset of [1, 3]) {
      for (const logout of [true, false]) {
        const f = traveller(t, at);
        assert.ok(Voyages.travel(f.player, route));
        h.ticks(f, offset);
        if (logout) f.player.onLogout();
        else await stopCalledOff();
        h.ticks(f, 8);
        assert.deepEqual(where(f), deck);
        assert.equal(f.messages.filter(m => m.text.startsWith("You board the ship")).length, 1);
        free(f);
        if (!logout) {
          f.player.moveTo(new h.core.Location(...at));
          assert.ok(Voyages.travel(f.player, route));
          h.ticks(f, 9);
          assert.deepEqual(where(f), deck);
          free(f);
        }
      }
    }
  });
}

test("each recorded departure sends cue 171 for 4,500 ms", t => {
  for (const [route, at] of routes) {
    const f = traveller(t, at), sent = record(f);
    assert.ok(Voyages.travel(f.player, route));
    assert.deepEqual(sent(encodePlayJingle(171, 4500)), [f.tick], route);
    h.ticks(f, 8);
  }
});

test("area music falls silent immediately before the short cue on each route", t => {
  for (const [route, at] of routes) {
    const f = traveller(t, at), session = f.player.getSession();
    session.setCurrentMusicTrack(180);
    const sent = t.mock.method(session, "sendClientPacket");
    assert.ok(Voyages.travel(f.player, route));
    const music = sent.mock.calls.map(call => call.arguments[0])
      .filter(frame => frame[0] === encodePlaySong(0)[0] || frame[0] === encodePlayJingle(0)[0]);
    assert.deepEqual(music.slice(-2), [encodePlaySong(147, SONG_NO_FADES), encodePlayJingle(171, 4500)], route);
    h.ticks(f, 8);
  }
});

for (const exit of ["cancelled force", "obstacle", "released hold"]) {
  const lands = exit !== "cancelled force";
  test("deck crossing " + (lands ? "still lands after " : "stops before landing on ") + exit, t => {
    const [route, at, deck] = routes[0], f = traveller(t, at), { player } = f;
    assert.ok(Voyages.travel(player, route));
    h.tick(f);
    if (exit === "cancelled force") {
      const { TaskManager, ForceMovementTask, ForceMovement, Location } = h.core;
      const task = new ForceMovementTask(player, 4,
        new ForceMovement(player.getLocation().clone(), new Location(1, 0, 0), 0, 30, 0, -1));
      TaskManager.submit(task);
      task.stop();
      assert.equal(player.getForceMovement(), null);
    } else if (exit === "obstacle") {
      runner.run({ player }, [{ wait: 10 }], { busyVarbit: false });
    } else player.getMovementQueue().setBlockMovement(false);
    h.ticks(f, 4);
    assert.deepEqual(where(f), lands ? deck : at);
    if (!lands) assert.equal(Common.travelling(player), false);
    h.ticks(f, 10);
    assert.equal(runner.isBusy(player), false);
    free(f);
  });
}

for (const [name, itemId, option] of [["Bullroarer", 716, "Swing"], ["Dossier", 9589, "Read"]]) {
  test("a paid deck crossing lands when the passenger uses a " + name, async t => {
    for (const offset of [0, 1, 2, 3]) {
      const f = h.actor(t, { at: [2679, 3275, 0], stage: 0 }), { player } = f, inventory = player.getInventory();
      inventory.adds(995, 30);
      inventory.adds(itemId, 1);
      const npc = h.spawn(f, 3650, [2679, 3276, 0]);
      h.ticks(f, 2);
      await h.dispatch(f, { type: "npc_option", index: npc.getIndex(), clickType: 3 });
      assert.ok(Common.travelling(player));
      assert.equal(inventory.getAmount(995), 0);
      h.ticks(f, offset);
      const before = player.getMovementQueue().getBlockMovementGeneration();
      await h.dispatch(f, { type: "inventory_action", slot: inventory.getSlotForItemId(itemId), itemId, widgetId: 149 << 16, option });
      assert.notEqual(player.getMovementQueue().getBlockMovementGeneration(), before);
      h.ticks(f, 16);
      assert.deepEqual(where(f), [2775, 3233, 1]);
      assert.equal(f.messages.filter(m => m.text.startsWith("You board the ship")).length, 1);
      free(f);
    }
  });
}

test("deck crossing settles once on removal by the world", t => {
  const [route, at, deck] = routes[0];
  for (const offset of [0, 1, 2, 3]) {
    const f = traveller(t, at);
    assert.ok(Voyages.travel(f.player, route));
    h.ticks(f, offset);
    f.player.requestLogout();
    assert.ok(f.player.isLeavingWorld());
    h.core.World.process();
    assert.equal(f.player.isRegistered(), false);
    assert.deepEqual(where(f), deck);
    assert.equal(f.messages.filter(m => m.text.startsWith("You board the ship")).length, 1);
    free(f);
  }
});

test("deck crossing cannot start during logout or an obstacle", t => {
  const [route, at] = routes[0];
  for (const logout of [true, false]) {
    const f = traveller(t, at), { player } = f;
    if (logout) player.requestLogout();
    else runner.run({ player }, [{ wait: 10 }], { busyVarbit: false });
    const generation = player.getMovementQueue().getBlockMovementGeneration();
    const accepted = Voyages.travel(player, route);
    if (logout) h.core.World.process();
    assert.equal(accepted, false);
    if (!logout) assert.equal(player.getMovementQueue().getBlockMovementGeneration(), generation);
    if (!logout) h.ticks(f, 12);
    assert.deepEqual(where(f), at);
  }
});

const cancelAfterWatcher = require("./helpers/cancel-after-watcher.cjs");
for (const [route, at] of routes.filter(([name]) => ["barnaby-brimhaven", "kourend-piscarilius"].includes(name))) {
  for (const world of [false, true]) {
    test("deck crossing yields to a late cancelled force on " + route + (world ? " via World.process" : " via harness"), t => {
      const f = traveller(t, at);
      assert.ok(Voyages.travel(f.player, route));
      const checkReset = cancelAfterWatcher(f.player);
      const tick = () => world ? h.core.World.process() : h.tick(f);
      tick();
      checkReset();
      tick();
      tick();
      assert.deepEqual(where(f), at);
      assert.equal(f.messages.some(m => m.text.startsWith("You board the ship")), false);
      free(f);
    });
  }
}
