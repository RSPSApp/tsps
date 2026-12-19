// Run after `yarn build`: node --test tests/falcon-return.test.cjs
//
// Falconry (rsprox local 1001530 and the other captures, rev 242/243): retrieving a caught kebbit
// only removes the falcon NPC; the only return flight live sends is on a miss, as an out-and-back
// pair sent on the launch tick. These drive the real catchFalcon/retrieve paths.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const Data = require("../plugins/skills/hunter/Data.Hunter");
const Context = require("../plugins/skills/hunter/Context.Hunter");
const Catching = require("../plugins/skills/hunter/Catching.Hunter");

let core, falconry, spotted, next = 9720;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2376, 3606);
  PM.emitServerStartup({});
  falconry = Data.build(core).falconry;
  spotted = falconry.find((entry) => entry.npc === core.NpcIdentifiers.SPOTTED_KEBBIT);
});
after(() => PM.emitServerShutdown({}));

function harness(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++); player.setUsername("falconer" + next); player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.getSkillManager().setMaxLevel(core.Skill.HUNTER, 43).setCurrentLevel(core.Skill.HUNTER, 43);
  player.setLocation(new core.Location(2376, 3606, 0)); player.needsPlacement = false;
  player.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.FALCONERS_GLOVE_2, 1));
  player.getEquipment().refreshItems();
  const c = new ClientConnection(channel); c.player = player;
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  const tick = () => {
    core.TaskManager.processWalkTo(player.getIndex());
    player.getMovementQueue().process();
    core.TaskManager.process();
    c.processTurnPackets();
  };
  return { player, tick };
}

/** Records projectiles instead of sending them, keeping Projectile.arrivalCycles. */
function recordProjectiles() {
  const sent = [];
  const original = Context.H.core;
  class RecordingProjectile extends original.Projectile {
    constructor(from, to, lockon, projectileId, delay, speed, startHeight, endHeight, privateArea) {
      super(from, to, lockon, projectileId, delay, speed, startHeight, endHeight, privateArea);
      Object.assign(this, { from, to, lockon, projectileId, delay, speed, startHeight, endHeight, privateArea });
    }
    withAngle(angle) { this.angle = angle; return this; }
    withProgress(progress) { this.progress = progress; return this; }
    sendProjectile() { sent.push(this); return this; }
  }
  // The core API is frozen; Catching reads the whole object through Context.H.core.
  Context.H.core = { ...original, Projectile: RecordingProjectile };
  return { sent, restore: () => { Context.H.core = original; } };
}

function spawnKebbit() {
  return PM.spawnNpc({ id: spotted.npc, x: 2380, y: 3606, z: 0, wanderRadius: 0 });
}

test("a miss sends the recorded out-and-back pair on the launch tick", (t) => {
  const { player, tick } = harness(t);
  const random = Math.random;
  const recording = recordProjectiles();
  Math.random = () => 0.999;
  try {
    const kebbit = spawnKebbit();
    Catching.catchNpc({ player, npc: kebbit, npcId: spotted.npc });
    assert.equal(recording.sent.length, 2, "both legs on the launch tick");
    const [out, back] = recording.sent;
    assert.equal(out.projectileId, 922);
    assert.equal(out.lockon, null, "leg 1 aims at the kebbit's tile, no NPC lock");
    assert.deepEqual([out.from.getX(), out.from.getY()], [2376, 3606], "leg 1 starts at the glove");
    assert.deepEqual([out.to.getX(), out.to.getY()], [2380, 3606], "leg 1 ends on the kebbit's tile");
    assert.deepEqual([out.delay, out.startHeight, out.endHeight], [24, 150, 50]);
    assert.equal(out.speed, 24 + 8 * 4, "8 cycles per tile out");
    assert.deepEqual([out.angle, out.progress], [0, 64]);

    assert.equal(back.projectileId, 922);
    assert.equal(back.lockon, player, "leg 2 locks on the player");
    assert.deepEqual([back.from.getX(), back.from.getY()], [2380, 3606], "leg 2 starts on the kebbit's tile");
    assert.deepEqual([back.delay, back.startHeight, back.endHeight], [out.speed, 50, 100]);
    assert.equal(back.speed, out.speed + 16 * 4, "16 cycles per tile back");
    assert.deepEqual([back.angle, back.progress], [0, 0]);

    const returnTicks = Math.ceil(back.speed / 30);
    for (let elapsed = 1; elapsed < returnTicks; elapsed++) {
      tick();
      assert.equal(player.getEquipment().get(core.Equipment.WEAPON_SLOT).getId(), core.ItemIdentifiers.FALCONERS_GLOVE,
        "the glove stays empty while the return leg is flying");
      Catching.catchNpc({ player, npc: kebbit, npcId: spotted.npc });
      assert.equal(recording.sent.length, 2, "a second falcon cannot launch before the return lands");
    }
    tick();
    assert.equal(player.getEquipment().get(core.Equipment.WEAPON_SLOT).getId(), core.ItemIdentifiers.FALCONERS_GLOVE_2);
    Catching.catchNpc({ player, npc: kebbit, npcId: spotted.npc });
    assert.equal(recording.sent.length, 4, "the next launch is available when the return lands");
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    for (let i = 0; i < returnTicks; i++) tick();
    assert.equal(player.getEquipment().get(core.Equipment.WEAPON_SLOT).getId(), -1,
      "cleanup cancels a pending return instead of putting the glove back on");
  } finally {
    Math.random = random;
    recording.restore();
  }
});

test("retrieving a caught falcon sends no return flight", (t) => {
  const { player, tick } = harness(t);
  const random = Math.random;
  const recording = recordProjectiles();
  Math.random = () => 0;
  try {
    const kebbit = spawnKebbit();
    Catching.catchNpc({ player, npc: kebbit, npcId: spotted.npc });
    assert.equal(recording.sent.length, 1, "the catch projectile only");
    for (let i = 0; i < 4; i++) tick();
    const falcon = [...core.World.getNpcs()].find((npc) => npc?.getId() === spotted.falcon
      && npc.getOwner?.() === player);
    assert.ok(falcon, "the falcon settled on the prey");
    assert.ok(falcon.isVisible(), "the falcon can be retrieved");

    recording.sent.length = 0;
    Catching.retrieve({ player, npc: falcon });
    for (let i = 0; i < 2; i++) tick();
    assert.deepEqual(recording.sent, [], "live sends no projectile back on retrieve");
  } finally {
    Math.random = random;
    recording.restore();
  }
});

/**
 * Records the hint-arrow packets and game messages the falconry sends this player, in order (the real
 * PacketSender still sends them).
 */
function recordHints(player) {
  const sender = player.getPacketSender();
  const log = [];
  const varbit = core.CacheDefinitions.getVarbitId("current_hint_arrow");
  for (const name of ["sendEntityHint", "clearHintArrow", "sendVarbit"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => {
      if (name === "sendEntityHint") log.push(["arrow", args[0]]);
      else if (name === "clearHintArrow") log.push(["reset"]);
      else if (args[0] === varbit) log.push(["varbit", args[1]]);
      return original(...args);
    };
  }
  const message = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { log.push(["message", text]); return message(text, ...rest); };
  return log;
}

const CATCH = "The falcon successfully swoops down and captures the kebbit.";
const ownFalcon = (player) => [...core.World.getNpcs()].find((npc) => npc?.getId() === spotted.falcon && npc.getOwner?.() === player);

/** Sends the falcon and ticks to the catch line; returns the falcon (still hidden) and the log from that tick. */
function catchOne(player, tick, log) {
  const kebbit = spawnKebbit();
  Catching.catchNpc({ player, npc: kebbit, npcId: spotted.npc });
  for (let i = 0; i < 4 && !log.some(([kind, text]) => kind === "message" && text === CATCH); i++) {
    log.length = 0;
    tick();
  }
  const falcon = ownFalcon(player);
  assert.ok(falcon, "the falcon holds the catch");
  return falcon;
}

/** Ticks until the falcon is drawn, then stands the player next to it and retrieves it. */
function retrieveOne(player, tick, falcon, log) {
  for (let i = 0; i < 4 && !falcon.isVisible(); i++) tick();
  assert.ok(falcon.isVisible(), "the falcon settled on the prey");
  log.length = 0;
  player.setLocation(new core.Location(falcon.getLocation().getX() - 1, falcon.getLocation().getY(), 0));
  Catching.retrieve({ player, npc: falcon });
  for (let i = 0; i < 2; i++) tick();
  assert.equal(falcon.isRegistered(), false, "the falcon was retrieved");
}

const filtered = (log) => log.filter(([kind, text]) => kind !== "message" || /falcon/.test(text));

// Wiki (Falconry): "A yellow arrow marks the location of the falcon with its catch." rsprox 920669 (rev 243,
// normal world) t5812: current_hint_arrow 5, the catch line, a reset and the NPC arrow on one tick; t5818: the
// retrieve line with the fur and bones, current_hint_arrow 0 and a reset.
test("the catch line and hint arrow come on the catch tick; retrieving clears the arrow", (t) => {
  const { player, tick } = harness(t);
  const random = Math.random;
  const recording = recordProjectiles();
  Math.random = () => 0;
  try {
    const log = recordHints(player);
    const falcon = catchOne(player, tick, log);
    assert.equal(falcon.isVisible(), false, "the arrow is sent before the falcon is drawn");
    assert.deepEqual(filtered(log), [["varbit", 5], ["reset"], ["arrow", falcon], ["message", CATCH]]);
    log.length = 0;
    for (let i = 0; i < 4 && !falcon.isVisible(); i++) tick();
    assert.deepEqual(log.filter(([kind]) => kind !== "message"), [], "no second arrow when the falcon appears");
    retrieveOne(player, tick, falcon, log);
    assert.deepEqual(filtered(log), [["message", "You retrieve the falcon as well as the fur of the dead kebbit."], ["varbit", 0], ["reset"]]);
    assert.ok(player.getInventory().contains(spotted.fur), "the fur was given");
  } finally {
    Math.random = random;
    recording.restore();
  }
});

// rsprox 920669 t6067: with a full pack nothing is given and the line is the short one.
test("retrieving with a full inventory says only that the falcon is retrieved", (t) => {
  const { player, tick } = harness(t);
  const random = Math.random;
  const recording = recordProjectiles();
  Math.random = () => 0;
  try {
    const log = recordHints(player);
    const falcon = catchOne(player, tick, log);
    const inventory = player.getInventory();
    for (let slot = 0; slot < inventory.capacity(); slot++) inventory.set(slot, new core.Item(core.ItemIdentifiers.LOGS, 1));
    retrieveOne(player, tick, falcon, log);
    assert.deepEqual(filtered(log), [["message", "You retrieve the falcon."], ["varbit", 0], ["reset"]]);
    assert.equal(inventory.contains(spotted.fur), false, "nothing fits");
  } finally {
    Math.random = random;
    recording.restore();
  }
});

test("the hint arrow is cleared when the falcon leaves its prey", (t) => {
  const { player, tick } = harness(t);
  const random = Math.random;
  const recording = recordProjectiles();
  Math.random = () => 0;
  try {
    const log = recordHints(player);
    const falcon = catchOne(player, tick, log);
    log.length = 0;
    for (let i = 0; i < 100 && falcon.isRegistered(); i++) tick();
    assert.equal(falcon.isRegistered(), false, "the falcon flew off");
    const hints = log.filter(([kind]) => kind !== "message");
    // Other plugins may reset this player's arrow during the 100 ticks; the falconry's own clear is varbit 0 then a reset.
    assert.deepEqual(hints.slice(-2), [["varbit", 0], ["reset"]]);
    assert.equal(hints.filter(([kind]) => kind !== "reset").length, 1, "one clear, no arrow sent again");
  } finally {
    Math.random = random;
    recording.restore();
  }
});
