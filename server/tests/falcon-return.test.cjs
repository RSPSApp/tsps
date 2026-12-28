// Run after `yarn build`: node --test tests/falcon-return.test.cjs
//
// Falconry (rev 242 ee08cc19, rev 243 00650d2d / c998521c / 9471df2d / 6358fd9e): launch/catch/retrieve
// sounds, floor(cycles/30)+1 catch & miss timing, launch-tick hit graphic 923, add_overlaytimer_npc (5471),
// spam chat types, mid-flight movement, 101-tick expiry, and miss return flights. Drives real catchFalcon/retrieve paths.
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

test("a miss sends the recorded out-and-back pair, launch sounds 2633/2634, and the live spam miss line on the return tick even if the player moves", (t) => {
  const { player, tick } = harness(t);
  const random = Math.random;
  const recording = recordProjectiles();
  const log = recordHints(player);
  Math.random = () => 0.999;
  try {
    const kebbit = spawnKebbit();
    Catching.catchNpc({ player, npc: kebbit, npcId: spotted.npc });
    assert.equal(recording.sent.length, 2, "both legs on the launch tick");
    assert.deepEqual(
      log.filter(([kind]) => kind === "sound"),
      [["sound", 2633, 1, 0], ["sound", 2634, 1, 0]],
      "launch plays hunting_falcon_fly (2633) and hunting_falcon_swoop (2634)",
    );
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

    // Move while the falcon is flying; moving does not cancel the flight (Wiki 19 Aug 2026).
    player.setLocation(new core.Location(2378, 3604, 0));
    log.length = 0;
    // Distance 4 miss: returnCycles = 120 -> floor(120/30) + 1 = 5 ticks (c998521c t1157->t1162, 9471df2d t1141->t1146).
    const returnTicks = Math.floor(back.speed / 30) + 1;
    assert.equal(back.speed, 120);
    assert.equal(returnTicks, 5, "distance-4 120-cycle miss resolves in 5 ticks, not 4");
    for (let elapsed = 1; elapsed < returnTicks; elapsed++) {
      tick();
      assert.equal(player.getEquipment().get(core.Equipment.WEAPON_SLOT).getId(), core.ItemIdentifiers.FALCONERS_GLOVE,
        "the glove stays empty while the return leg is flying");
      assert.equal(log.some(([kind, text]) => kind === "spam" || (kind === "message" && /evades|misses/i.test(text))), false,
        "no premature miss line before the return tick");
      Catching.catchNpc({ player, npc: kebbit, npcId: spotted.npc });
      assert.equal(recording.sent.length, 2, "a second falcon cannot launch before the return lands");
    }
    tick();
    assert.equal(player.getEquipment().get(core.Equipment.WEAPON_SLOT).getId(), core.ItemIdentifiers.FALCONERS_GLOVE_2);
    assert.deepEqual(
      log.filter(([kind]) => kind === "spam"),
      [["spam", "The falcon swoops down on the kebbit, but just misses catching it."]],
      "live spam miss line lands on the exact return tick (ee08cc19 t17534, 00650d2d t5063, c998521c t1162)",
    );

    // Distance 3 miss (96 cycles -> floor(96/30) + 1 = 4 ticks; c998521c t1176->t1180, ee08cc19 t17609->t17613).
    player.setLocation(new core.Location(2377, 3606, 0)); // 3 tiles west of kebbit at (2380, 3606)
    log.length = 0;
    Catching.catchNpc({ player, npc: kebbit, npcId: spotted.npc });
    assert.equal(recording.sent.length, 4, "the next launch is available when the return lands");
    const back3 = recording.sent[3];
    assert.equal(back3.speed, 96);
    for (let elapsed = 1; elapsed < 4; elapsed++) {
      tick();
      assert.equal(player.getEquipment().get(core.Equipment.WEAPON_SLOT).getId(), core.ItemIdentifiers.FALCONERS_GLOVE);
    }
    tick();
    assert.equal(player.getEquipment().get(core.Equipment.WEAPON_SLOT).getId(), core.ItemIdentifiers.FALCONERS_GLOVE_2,
      "distance-3 96-cycle miss resolves on tick +4");

    Catching.catchNpc({ player, npc: kebbit, npcId: spotted.npc });
    assert.equal(recording.sent.length, 6);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    assert.equal(player.getEquipment().get(core.Equipment.WEAPON_SLOT).getId(), core.ItemIdentifiers.FALCONERS_GLOVE_2,
      "a logout on the grounds ends the flight with the falcon back on the glove");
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
 * Records the hint-arrow, sound, CS2 script, spam, and game-message packets falconry sends this player,
 * in order (the real PacketSender still sends them).
 */
function recordHints(player) {
  const sender = player.getPacketSender();
  const log = [];
  const varbit = core.CacheDefinitions.getVarbitId("current_hint_arrow");
  for (const name of ["sendEntityHint", "clearHintArrow", "sendVarbit", "sendSound", "sendClientScript", "sendTypedMessage"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => {
      if (name === "sendEntityHint") log.push(["arrow", args[0]]);
      else if (name === "clearHintArrow") log.push(["reset"]);
      else if (name === "sendVarbit" && args[0] === varbit) log.push(["varbit", args[1]]);
      else if (name === "sendSound") log.push(["sound", args[0], args[1], args[2]]);
      else if (name === "sendClientScript" && args[0] === 5471) log.push(["script", ...args]);
      else if (name === "sendTypedMessage" && args[0] === core.ChatType.SPAM) log.push(["spam", args[1]]);
      return original(...args);
    };
  }
  const message = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { log.push(["message", text]); return message(text, ...rest); };
  return log;
}

const CATCH = "The falcon successfully swoops down and captures the kebbit.";
const ownFalcon = (player) => [...core.World.getNpcs()].find((npc) => npc?.getId() === spotted.falcon && npc.getOwner?.() === player);

/** Sends the falcon (recording hit graphic 923 on the launch tick) and ticks to the catch line. */
function catchOne(player, tick, log, { moveMidFlight = false } = {}) {
  const kebbit = spawnKebbit(); // 4 tiles east -> arrival = 24 + 8*4 = 56 -> floor(56/30) + 1 = 2 ticks
  const hitGraphics = [];
  const baseGraphic = kebbit.performGraphic.bind(kebbit);
  kebbit.performGraphic = (g) => { hitGraphics.push([g.getId(), g.getDelay(), g.getHeight()]); return baseGraphic(g); };
  log.length = 0;
  Catching.catchNpc({ player, npc: kebbit, npcId: spotted.npc });
  assert.deepEqual(hitGraphics, [[923, 56, 0]], "falcon_hit_anim (923, delay=arrival) sent on the launch tick");
  assert.deepEqual(
    log.filter(([kind]) => kind === "sound"),
    [["sound", 2633, 1, 0], ["sound", 2634, 1, 0]],
    "launch plays 2633 and 2634",
  );
  if (moveMidFlight) player.setLocation(new core.Location(2374, 3604, 0));
  log.length = 0;
  tick(); // tick +1: still in flight (floor(56/30) + 1 === 2)
  assert.equal(ownFalcon(player), undefined, "not caught yet on tick +1 for 4-tile flight (ee08cc19 t17542->t17544)");
  log.length = 0;
  tick(); // tick +2: catch resolves
  const falcon = ownFalcon(player);
  assert.ok(falcon, "the falcon holds the catch on tick +2 (floor(56/30) + 1)");
  return falcon;
}

/** Stands the player next to the falcon and retrieves it. */
function retrieveOne(player, tick, falcon, log) {
  assert.ok(falcon.isVisible(), "the falcon is immediately visible on the catch tick (ee08cc19 t17495, 00650d2d t4967)");
  log.length = 0;
  player.setLocation(new core.Location(falcon.getLocation().getX() - 1, falcon.getLocation().getY(), 0));
  Catching.retrieve({ player, npc: falcon });
  for (let i = 0; i < 2; i++) tick();
  assert.equal(falcon.isRegistered(), false, "the falcon was retrieved");
}

const filtered = (log) => log.filter(([kind, text]) => (kind !== "message" && kind !== "spam") || /falcon/.test(text));

// Rev 242 ee08cc19 t17492-t17501 & rev 243 00650d2d t4964-t4975: launch sends 923 (delay=arrival) +
// sounds 2633/2634; at floor(arrival/30)+1 ticks the falcon appears immediately with current_hint_arrow 5,
// hint arrow, add_overlaytimer_npc (5471), sound 528, and spam catch line; moving mid-flight does not
// cancel (Wiki 19 Aug 2026); retrieving plays sound 2581, spam retrieve line, and clears the arrow.
test("catch resolves at floor(arrival/30)+1 even when moving mid-flight, with 5471, sounds 528/2581, spam lines, and hint arrow", (t) => {
  const { player, tick } = harness(t);
  const random = Math.random;
  const recording = recordProjectiles();
  Math.random = () => 0;
  try {
    const log = recordHints(player);
    const falcon = catchOne(player, tick, log, { moveMidFlight: true });
    assert.equal(falcon.isVisible(), true, "falcon is visible immediately on the catch tick");
    const npcUid = ((falcon.getId() << 16) | (falcon.getIndex() & 0xFFFF)) >>> 0;
    assert.deepEqual(filtered(log), [
      ["varbit", 5],
      ["reset"],
      ["arrow", falcon],
      ["script", 5471, npcUid, 4, 109, 2031427, 1],
      ["sound", 528, 1, 0],
      ["spam", CATCH],
    ]);
    retrieveOne(player, tick, falcon, log);
    assert.deepEqual(filtered(log), [
      ["spam", "You retrieve the falcon as well as the fur of the dead kebbit."],
      ["sound", 2581, 1, 0],
      ["varbit", 0],
      ["reset"],
    ]);
    assert.ok(player.getInventory().contains(spotted.fur), "the fur was given");
  } finally {
    Math.random = random;
    recording.restore();
  }
});

// Rev 243 00650d2d (e.g. t5209, t5222, t5240) & 920669 t6067: with a full pack nothing is given,
// the short spam line and sound 2581 still play.
test("retrieving with a full inventory says only that the falcon is retrieved and plays sound 2581", (t) => {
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
    assert.deepEqual(filtered(log), [
      ["spam", "You retrieve the falcon."],
      ["sound", 2581, 1, 0],
      ["varbit", 0],
      ["reset"],
    ]);
    assert.equal(inventory.contains(spotted.fur), false, "nothing fits");
  } finally {
    Math.random = random;
    recording.restore();
  }
});

// Wiki (Falconry, 19 August 2026): "Furs are only discarded if both the player's fur pouch and inventory are full."
test("with a full inventory an open fur pouch takes the fur until it is full; a closed one takes none", (t) => {
  const Storage = require("../plugins/items/storage/Common.StorageItems");
  const I = core.ItemIdentifiers;
  const random = Math.random;
  const recording = recordProjectiles();
  Math.random = () => 0;
  try {
    for (const [pouch, held, after, line] of [
      [I.SMALL_FUR_POUCH_OPEN_, 0, 1, "You retrieve the falcon as well as the fur of the dead kebbit."],
      [I.SMALL_FUR_POUCH_OPEN_, 13, 14, "You retrieve the falcon as well as the fur of the dead kebbit."],
      [I.SMALL_FUR_POUCH_OPEN_, 14, 14, "You retrieve the falcon."],
      [I.SMALL_FUR_POUCH, 0, 0, "You retrieve the falcon."],
    ]) {
      const { player, tick } = harness(t);
      const log = recordHints(player);
      const inventory = player.getInventory();
      inventory.set(0, new core.Item(pouch, 1));
      const pouches = Storage.FAMILIES.get("fur-pouch");
      if (held > 0) Storage.store(player, pouches, spotted.fur, held);
      const falcon = catchOne(player, tick, log);
      for (let slot = 1; slot < inventory.capacity(); slot++) inventory.set(slot, new core.Item(I.LOGS, 1));
      retrieveOne(player, tick, falcon, log);
      assert.deepEqual(filtered(log)[0], ["spam", line], `pouch ${pouch} with ${held}`);
      assert.equal(Storage.amountOf(player, pouches, spotted.fur), after, `pouch ${pouch} with ${held}`);
      assert.equal(inventory.contains(spotted.fur), false);
      assert.equal(inventory.contains(I.BONES), false, "the bones are discarded");
    }
  } finally {
    Math.random = random;
    recording.restore();
  }
});

// Wiki (Falconry): an open meat pouch collects the raw dashing kebbit, as an open fur pouch does the fur.
test("with a full inventory an open meat pouch takes the raw dashing kebbit; a closed one takes none", (t) => {
  const Storage = require("../plugins/items/storage/Common.StorageItems");
  const I = core.ItemIdentifiers;
  const dashing = falconry.find((entry) => entry.npc === core.NpcIdentifiers.DASHING_KEBBIT);
  const pouches = Storage.FAMILIES.get("meat-pouch");
  const own = spotted;
  const random = Math.random;
  const recording = recordProjectiles();
  Math.random = () => 0;
  spotted = dashing; // the helpers send the falcon after `spotted`
  try {
    for (const [pouch, after] of [[I.SMALL_MEAT_POUCH_OPEN_, 1], [I.SMALL_MEAT_POUCH, 0]]) {
      const { player, tick } = harness(t);
      player.getSkillManager().setMaxLevel(core.Skill.HUNTER, 99).setCurrentLevel(core.Skill.HUNTER, 99);
      const log = recordHints(player);
      const inventory = player.getInventory();
      inventory.set(0, new core.Item(pouch, 1));
      const falcon = catchOne(player, tick, log);
      for (let slot = 1; slot < inventory.capacity(); slot++) inventory.set(slot, new core.Item(I.LOGS, 1));
      retrieveOne(player, tick, falcon, log);
      assert.equal(Storage.amountOf(player, pouches, I.RAW_DASHING_KEBBIT), after, `pouch ${pouch}`);
      assert.deepEqual(filtered(log)[0], ["spam", "You retrieve the falcon."], "the fur found no room");
      assert.equal(inventory.contains(I.RAW_DASHING_KEBBIT), false);
    }
  } finally {
    spotted = own;
    Math.random = random;
    recording.restore();
  }
});

// rsprox.com 00650d2d t5191: with one slot left the fur goes in and the bones are discarded.
test("the last free slot takes the fur, not the bones, without a pouch or with a full one", (t) => {
  const Storage = require("../plugins/items/storage/Common.StorageItems");
  const I = core.ItemIdentifiers;
  const random = Math.random;
  const recording = recordProjectiles();
  Math.random = () => 0;
  try {
    for (const first of [I.LOGS, I.SMALL_FUR_POUCH_OPEN_]) {
      const { player, tick } = harness(t);
      const log = recordHints(player);
      const inventory = player.getInventory();
      inventory.set(0, new core.Item(first, 1));
      const pouches = Storage.FAMILIES.get("fur-pouch");
      if (first !== I.LOGS) Storage.store(player, pouches, spotted.fur, 14);
      const falcon = catchOne(player, tick, log);
      for (let slot = 1; slot < inventory.capacity(); slot++) inventory.set(slot, slot === 20 ? new core.Item(-1, 0) : new core.Item(I.LOGS, 1));
      retrieveOne(player, tick, falcon, log);
      assert.deepEqual(filtered(log)[0], ["spam", "You retrieve the falcon as well as the fur of the dead kebbit."]);
      assert.equal(inventory.getAmount(spotted.fur), 1);
      assert.equal(inventory.contains(I.BONES), false);
    }
  } finally {
    Math.random = random;
    recording.restore();
  }
});

test("leaving the falconry grounds mid-flight cancels the pending catch and releases the kebbit reservation", (t) => {
  const { player, tick } = harness(t);
  const random = Math.random;
  const recording = recordProjectiles();
  const log = recordHints(player);
  Math.random = () => 0;
  try {
    const kebbit = spawnKebbit();
    Catching.catchNpc({ player, npc: kebbit, npcId: spotted.npc });
    assert.equal(Context.H.reserved.has(kebbit), true, "kebbit is reserved while falcon flies");
    player.setLocation(new core.Location(3222, 3218, 0)); // teleport out of falconry grounds
    tick();
    tick();
    assert.equal(Context.H.reserved.has(kebbit), false, "kebbit reservation released on leave");
    assert.equal(ownFalcon(player), undefined, "no falcon spawned after leaving grounds");
    assert.equal(player.getEquipment().get(core.Equipment.WEAPON_SLOT).getId(), -1, "glove removed outside grounds");
    assert.deepEqual(log.filter(([kind]) => kind === "message"), [["message", "As you leave, Matthias' falcon flies back to him."]], "said once (ee08cc19 t25259)");
  } finally {
    Math.random = random;
    recording.restore();
  }
});

test("a teleport out says the falcon flies back on the tick it lands, with the glove gone", (t) => {
  const { player, tick } = harness(t);
  Catching.login({ player });
  const log = recordHints(player);
  const lines = () => log.filter(([kind]) => kind === "message").map(([, text]) => text);
  core.TeleportHandler.teleport(player, new core.Location(3222, 3218, 0), core.TeleportType.NORMAL, false);
  for (let i = 0; i < 10 && player.getLocation().getX() !== 3222; i++) {
    assert.deepEqual(lines(), [], "nothing before the landing");
    tick();
  }
  assert.equal(player.getLocation().getX(), 3222, "landed");
  assert.deepEqual(lines(), ["As you leave, Matthias' falcon flies back to him."], "on the landing tick (ee08cc19 t25259)");
  assert.equal(player.getEquipment().get(core.Equipment.WEAPON_SLOT).getId(), -1, "with the glove gone");
  for (let i = 0; i < 4; i++) tick();
  assert.equal(lines().length, 1, "said once");
});

test("the hint arrow is cleared and game message sent when the falcon leaves its prey at 101 ticks", (t) => {
  const { player, tick } = harness(t);
  const random = Math.random;
  const recording = recordProjectiles();
  Math.random = () => 0;
  try {
    const log = recordHints(player);
    const falcon = catchOne(player, tick, log);
    log.length = 0;
    for (let i = 0; i < 100; i++) tick();
    assert.equal(falcon.isRegistered(), true, "still holding prey at tick +100 (6358fd9e t12426->t12527)");
    tick(); // tick +101: natural expiry
    assert.equal(falcon.isRegistered(), false, "the falcon flew off at tick +101");
    assert.ok(log.some(([kind, text]) => kind === "message"
      && text === "Your falcon has left its prey. You see it heading back toward the falconer."),
      "unretrieved expiry is a normal game message (6358fd9e t12527)");
    assert.equal(player.getEquipment().get(core.Equipment.WEAPON_SLOT).getId(), core.ItemIdentifiers.FALCONERS_GLOVE,
      "the glove stays empty: the falcon is back with Matthias (6358fd9e t12527, 1002796 t12527, 1002985 t3679)");
    const hints = log.filter(([kind]) => kind === "varbit" || kind === "reset" || kind === "arrow");
    assert.deepEqual(hints.slice(-2), [["varbit", 0], ["reset"]]);
    assert.equal(hints.filter(([kind]) => kind !== "reset").length, 1, "one clear, no arrow sent again");
  } finally {
    Math.random = random;
    recording.restore();
  }
});
