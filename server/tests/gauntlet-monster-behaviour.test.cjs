// Run after `yarn build`: node --test tests/gauntlet-monster-behaviour.test.cjs
// The Gauntlet's monsters and its timing against live (rsprox 3276 and 3285, a seasonal world; the Hunllef and the maze
// are the main game's): the Hunllef roams its arena and a demi-boss its room until the player is theirs to fight, the
// Hunllef's death animation comes with the killing hit, and the fades are 50 cycles with the move 3 ticks on and the
// fade-in the tick after it. A real logged-in Player in a real run, both modes; assertions compare ids and numbers.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("gauntlet-monster-behaviour");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const RunState = require("../plugins/minigames/gauntlet/RunState.Gauntlet");
const Monsters = require("../plugins/minigames/gauntlet/Monsters.Gauntlet");
const Hunllef = require("../plugins/minigames/gauntlet/Hunllef.Gauntlet");

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function login(name) {
  const socket = { kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true, isOpen() { return this.readyState === 1; },
    send() { return true; }, onData() {}, onError() {}, onClose() {}, close() { this.readyState = 3; }, disconnect() {} };
  const connection = new ClientConnection(socket);
  connection.pending = { username: name, credentialName: name, isNewLoginAccount: true, profile: "main", passwordHash: "x", save: null, loginTokens: null, reconnect: false };
  connection.enterWorld(0, 0);
  connection.player.needsPlacement = false;
  return connection.player;
}
let clock = 0;
const settle = async (n) => { for (let i = 0; i < n; i++) { clock++; World.process(); await new Promise((resolve) => setImmediate(resolve)); } };

/** What the player is sent: the fades (script 948: its last argument is the cycles) and the chat lines, by tick. */
function listen(player) {
  const seen = { fades: [], messages: [] };
  const sender = player.getPacketSender();
  const sub = sender.sendSubInterface.bind(sender);
  sender.sendSubInterface = (...args) => {
    for (const script of args.at(-1)?.postScripts ?? []) {
      if (script.scriptId === 948) seen.fades.push({ tick: clock, out: script.args[1] === 255, cycles: script.args.at(-1) });
    }
    return sub(...args);
  };
  const say = player.sendMessage.bind(player);
  player.sendMessage = (message, ...rest) => { seen.messages.push({ tick: clock, text: String(message) }); return say(message, ...rest); };
  return seen;
}

const modes = [false, true];
const name = (corrupted) => (corrupted ? "corrupted" : "crystalline");

for (const corrupted of modes) {
  test(`entering a ${name(corrupted)} run: the fade is 50 cycles, the move 3 ticks after it starts and the fade-in the tick after the move (rsprox 3276 ticks 11076-11080)`, async () => {
    const player = login(`gntentry${corrupted ? "c" : "r"}${Date.now() % 100000}`);
    const seen = listen(player);
    const run = RunState.startRun(player, { corrupted, random: seeded(3) });
    try {
      for (let i = 0; i < 40 && !seen.messages.some((line) => line.text === "You enter the Gauntlet."); i++) await settle(1);
      await settle(3);
      const out = seen.fades.find((fade) => fade.out);
      const back = seen.fades.find((fade) => !fade.out);
      const entered = seen.messages.find((line) => line.text === "You enter the Gauntlet.");
      assert.ok(out && back && entered, JSON.stringify([seen.fades, seen.messages.length]));
      assert.equal(out.cycles, 50);
      assert.equal(back.cycles, 50);
      assert.equal(entered.tick - out.tick, 3, "the move 3 ticks after the fade-out");
      assert.equal(back.tick - entered.tick, 1, "the fade-in the tick after the move");
    } finally {
      run.end("exit", { fade: false });
      await settle(3);
    }
  });
}

/** The tiles a 5x5 Hunllef can stand on: its south-western tile over the arena less its width. */
function arenaBounds(run) {
  const min = run.hunllef.arenaTile(0, 0), max = run.hunllef.arenaTile(Hunllef.ARENA.size - Hunllef.SIZE, Hunllef.ARENA.size - Hunllef.SIZE);
  return { minX: min.getX(), minY: min.getY(), maxX: max.getX(), maxY: max.getY() };
}

for (const corrupted of modes) {
  test(`the ${name(corrupted)} Hunllef walks about its arena during the preparation time, then holds from the fight's start (rsprox 3276 ticks 10071-10635, 3285 ticks 1468-2261 and 2521-3196)`, async (t) => {
    t.mock.method(Math, "random", seeded(20260721));
    const player = login(`gntroam${corrupted ? "c" : "r"}${Date.now() % 100000}`);
    const run = RunState.startRun(player, { corrupted, random: seeded(4) });
    try {
      for (let i = 0; i < 40 && run.stage !== "prep"; i++) await settle(1);
      assert.equal(run.stage, "prep");
      const npc = run.hunllef.npc;
      const bounds = arenaBounds(run);
      const spots = new Set();
      for (let i = 0; i < 400; i++) {
        await settle(1);
        const at = npc.getLocation();
        spots.add(`${at.getX()},${at.getY()}`);
        assert.ok(at.getX() >= bounds.minX && at.getX() <= bounds.maxX && at.getY() >= bounds.minY && at.getY() <= bounds.maxY, `inside its arena at ${at.getX()},${at.getY()}`);
      }
      assert.ok(spots.size >= 6, `it walks about: ${spots.size} tiles in 400 ticks`);
      run.hunllef.start();
      assert.equal(npc.getMovementCoordinator().getRadius(), 0, "it stops walking about once the fight starts");
    } finally {
      run.end("exit", { fade: false });
      await settle(3);
    }
  });

  test(`a ${name(corrupted)} demi-boss walks about its room on the floor, off the doorway strips, until it has a target (rsprox 3276 and 3285: 2 to 16 steps in view before it faces the player)`, async (t) => {
    t.mock.method(Math, "random", seeded(20260721));
    const player = login(`gntdemi${corrupted ? "c" : "r"}${Date.now() % 100000}`);
    const run = RunState.startRun(player, { corrupted, random: seeded(6) });
    try {
      for (let i = 0; i < 40 && run.stage !== "prep"; i++) await settle(1);
      assert.equal(run.stage, "prep");
      // One edge room each, so one demi-boss does not stand in another's way.
      for (const [kind, [gridX, gridY]] of [["bear", [3, 0]], ["dragon", [0, 3]], ["dark_beast", [6, 3]]]) {
        const room = run.map.room(gridX, gridY);
        room.demiBoss = kind;
        assert.ok(run.lightRoom(gridX, gridY));
        const id = Monsters.MONSTERS[kind].ids[run.mode];
        const beasts = [...World.getNpcs()].filter((npc) => npc?.__gauntletRun === run && npc.getId() === id);
        const beast = beasts.at(-1);
        assert.ok(beast, `the ${kind} is in its room`);
        const size = beast.getSize();
        const origin = run.map.roomTile(room, 0, 0);
        // The player stays in the start room, far from it: it has no target, so it walks about.
        const spots = new Set();
        for (let i = 0; i < 150; i++) {
          await settle(1);
          const at = beast.getLocation();
          spots.add(`${at.getX()},${at.getY()}`);
          assert.ok(at.getX() >= origin.getX() + 3 && at.getX() + size - 1 <= origin.getX() + 12
            && at.getY() >= origin.getY() + 3 && at.getY() + size - 1 <= origin.getY() + 12, `the ${kind} on the floor at ${at.getX() - origin.getX()},${at.getY() - origin.getY()}`);
        }
        assert.ok(spots.size >= 2, `the ${kind} walks about: ${spots.size} tiles in 150 ticks`);
      }
    } finally {
      run.end("exit", { fade: false });
      await settle(3);
    }
  });
}

for (const corrupted of modes) {
  test(`killing the ${name(corrupted)} Hunllef: the animation and sound with the killing hit, the death form 3 ticks on, the times a tick after, the lobby 3 ticks after those, the fades 50 cycles (rsprox 3285 ticks 2348-2356 and 3413-3421)`, async () => {
    const player = login(`gntdeath${corrupted ? "c" : "r"}${Date.now() % 100000}`);
    const seen = listen(player);
    const run = RunState.startRun(player, { corrupted, random: seeded(8) });
    try {
      for (let i = 0; i < 40 && run.stage !== "prep"; i++) await settle(1);
      assert.equal(run.stage, "prep");
      run.stage = "boss";
      const fight = run.hunllef;
      fight.start();
      const npc = fight.npc;
      const heard = [];
      const sounds = core.Sounds.sendSound;
      core.Sounds.sendSound = (listener, sound) => { heard.push({ tick: clock, id: sound?.getId?.() ?? sound?.id }); return sounds(listener, sound); };
      try {
        npc.getCombat().addDamage(player, 8);
        npc.setHitpoints(0);
        const hit = clock;
        npc.appendDeath();
        const on = {};
        const first = (key, seen) => { if (seen && on[key] === undefined) on[key] = clock - hit; };
        const look = () => {
          first("animation", npc.getAnimation()?.getId() === 8421);
          first("sound", heard.some((entry) => entry.id === 4167));
          first("form", npc.getNpcTransformationId() === (corrupted ? 9038 : 9024));
          first("times", seen.messages.some((line) => line.text.includes("hallenge duration:")));
          first("lobby", player.getLocation().getX() === 3032);
        };
        look();
        for (let i = 0; i < 14; i++) { await settle(1); look(); }
        assert.deepEqual(on, { animation: 0, sound: 0, form: 3, times: 4, lobby: 7 });
        const out = seen.fades.filter((fade) => fade.out).at(-1), back = seen.fades.filter((fade) => !fade.out).at(-1);
        assert.equal(out.tick - hit, 4, "the fade-out with the times");
        assert.equal(back.tick - hit, 8, "the fade-in the tick after the lobby");
        assert.equal(out.cycles, 50);
        assert.equal(back.cycles, 50);
      } finally {
        core.Sounds.sendSound = sounds;
      }
    } finally {
      run.end("exit", { fade: false });
      await settle(3);
    }
  });
}

// #8986 point 2 against main: the dark beasts reach 10 like the dragons (22 July 2026: demi-bosses' range 16 to 10), not the
// ranged default of 6. Recordings before the update show them shooting from 8 tiles (236/911325 ticks 6749-6777, 237/01158
// tick 9427, 234/03285 tick 2938), so 6 was never live's.
test("every demi-boss that shoots reaches 10 tiles: the dark beasts, as the dragons", () => {
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
  const { Location } = require("../dist/game/model/Location");
  for (const id of [9033, 9034, 9047, 9048]) {
    const npc = new NPC(id, new Location(3200, 3200, 0));
    assert.equal(CombatFactory.getMethod(npc).attackDistance(npc), 10, String(id));
  }
});
