// Run after `yarn build`: node --test tests/loot-keys-killer-leaves.test.cjs
// A kill's loot keys go by where the victim died, not by where the killer stands when the death ends, five ticks after
// the killing blow. Wiki (Loot key, Death and key transfer): "If a player dies a PvP death with loot keys in the
// inventory, the existing loot keys will be transferred to an eligible opponent", and one who disengaged more than 30
// ticks before gets none: "the loot key will go to player C", who finished it. Real logins, world ticks, hits, movement,
// teleports, logouts, trades and deaths.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("loot-keys-killer");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { GameConstants } = require("../dist/game/GameConstants");
const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler");
const { TeleportType } = require("../dist/game/model/teleportation/TeleportType");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
const Keys = require("../plugins/items/LootKeys.plugin");
const Muspah = require("../plugins/bosses/phantommuspah/Lair.PhantomMuspah");
const { exitArena } = require("../plugins/minigames/bountyhunter/Entry.BountyHunter");

const WHIP = 4151, SCIMITAR = 1333, TWO_HANDED = 1319, RAKE = 5341, BONES = 526;
const LUMBRIDGE = [3222, 3218, 0];
/** Just inside the Wilderness, with the first safe tile south of it one step away; found from the map. */
let edge, outside;
let core;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  for (const [x, y] of [[3100, 3520], [3222, 3218], [3100, 3600]]) core.RegionManager.loadMapFiles(x, y, true);
  const wild = (x, y) => core.Wilderness.isInLocation(new core.Location(x, y, 0));
  for (let x = 3060; x < 3130 && !edge; x++) for (let y = 3518; y < 3530 && !edge; y++) {
    if (wild(x, y) && !wild(x, y - 1) && core.RegionManager.canMove(x, y, x, y - 1, 0, 1, 1, null)) {
      edge = [x, y, 0];
      outside = [x, y - 1, 0];
    }
  }
  assert.ok(edge, "a walkable tile at the edge of the Wilderness");
});

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; }, send: () => true, onData() {}, onError() {},
    onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

function enter(t, at) {
  const name = `lootkey${next++}`;
  const socket = channel();
  const connection = new ClientConnection(socket);
  connection.pending = { username: name, credentialName: name, isNewLoginAccount: true, profile: "main", passwordHash: "x",
    save: null, loginTokens: null, reconnect: false };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  PM.emitCustomEvent("gravestones:met-death", { player });
  player.moveTo(new core.Location(...at));
  player.needsPlacement = false;
  PM.emitCustomEvent("account:skip-onboarding", { player });
  player.getPacketSender().sendInterfaceRemoval(); // the character creator, which holds a new player still
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  player.setSkullType(core.SkullType.WHITE_SKULL);
  player.setSkullTimer(5000); // nothing kept
  const lines = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (line) => { lines.push(line); return send(line); };
  t.after(() => { socket.close(); ticks(1); });
  return { name, socket, connection, player, lines };
}

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
const inside = (item) => Keys.isLootKey(item) ? Keys.keyItems(item).map((entry) => entry.id) : [item.getId()];
const floor = (name) => World.getItems().filter((entry) => entry.getOwner() === name && !entry.isPendingRemoval());
const keysHeld = (player) => player.getInventory().getValidItems().filter(Keys.isLootKey);
const keysOnFloor = (name) => floor(name).filter((entry) => Keys.isLootKey(entry.getItem()));

/** How many of `id` there are in all: carried by anyone, inside anyone's keys, or on the floor. */
function copies(id, ...clients) {
  let total = 0;
  for (const { name, player } of clients) {
    const items = [...player.getInventory().getValidItems(), ...player.getEquipment().getValidItems(), ...floor(name).map((entry) => entry.getItem())];
    total += (player.getAttribute("gravestones:grave")?.items ?? []).filter((item) => item.id === id).length;
    total += items.flatMap(inside).filter((other) => other === id).length;
  }
  return total;
}

/** A killer and a victim who holds a key (a whip in it), a scimitar and a two-handed sword. */
function fight(t, { enabled = true, at = edge, killerAt = at } = {}) {
  const killer = enter(t, killerAt);
  const victim = enter(t, at);
  if (enabled) Keys.setLootKeysEnabled(killer.player, true);
  victim.player.getInventory().addItem(Keys.createKey([new core.Item(WHIP, 1)], 0));
  victim.player.getInventory().adds(SCIMITAR, 1);
  victim.player.getInventory().adds(TWO_HANDED, 1);
  victim.player.getCombat().addDamage(killer.player, 99);
  return { killer, victim };
}

function die(victim) {
  victim.player.setHitpoints(0);
  ticks(1);
}

/** Everything the victim had is in one place, once, and all of it the killer's. */
function once({ killer, victim }, label) {
  for (const id of [WHIP, SCIMITAR, TWO_HANDED]) {
    assert.equal(copies(id, killer, victim), 1, `${label}: one ${id}`);
    assert.equal(copies(id, killer), 1, `${label}: the killer's ${id}`);
  }
}

const LEAVE = {
  async "walks out"({ connection, player }) {
    await connection.dispatch([{ type: "move", worldX: outside[0], worldY: outside[1], modifierFlags: 0, run: false }]);
    ticks(2);
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], outside.slice(0, 2), "one step south");
  },
  async "teleports out"({ player }) {
    const to = new core.Location(...LUMBRIDGE);
    assert.equal(TeleportHandler.checkReqs(player, to), true);
    TeleportHandler.teleport(player, to, TeleportType.NORMAL, false);
    ticks(3);
  },
};

for (const [way, leave] of Object.entries(LEAVE)) {
  test(`a killer who ${way} before the death ends gets the victim's key and their own`, async (t) => {
    const f = fight(t);
    die(f.victim);
    await leave(f.killer);
    assert.equal(core.Wilderness.isIn(f.killer.player), false, "out of the Wilderness");
    assert.equal(f.victim.player.isFinishingDeath(), true, "with the death still running");
    assert.equal(keysHeld(f.killer.player).length, 0);
    ticks(8);
    const keys = keysHeld(f.killer.player);
    assert.equal(keys.length, 2);
    assert.deepEqual(keys.map((key) => inside(key).sort()).sort(), [[SCIMITAR, TWO_HANDED].sort(), [WHIP]].sort());
    assert.notEqual(keys[0].getId(), keys[1].getId(), "a first and a second key");
    once(f, way);
  });

  test(`with loot keys off, a killer who ${way} still gets the victim's key; the rest is on the floor`, async (t) => {
    const f = fight(t, { enabled: false });
    die(f.victim);
    await leave(f.killer);
    ticks(8);
    assert.deepEqual(keysHeld(f.killer.player).flatMap(inside), [WHIP]);
    assert.equal(floor(f.killer.name).filter((entry) => [SCIMITAR, TWO_HANDED].includes(entry.getItem().getId())).length, 2);
    once(f, way);
  });
}

test("a killer who logs out before the death ends leaves with both keys", async (t) => {
  for (const way of ["the button", "a lost connection"]) {
    const f = fight(t);
    die(f.victim);
    f.killer.player.moveTo(new core.Location(...LUMBRIDGE));
    if (way === "a lost connection") f.killer.socket.close();
    else await f.killer.connection.dispatch([{ type: "logout" }]);
    ticks(8);
    if (way === "the button") {
      await f.killer.connection.dispatch([{ type: "logout" }]);
      ticks(2);
    }
    assert.notEqual(World.getPlayerByName(f.killer.name), f.killer.player, `${way}: gone`);
    await new Promise((resolve) => setImmediate(resolve));
    const back = { name: f.killer.name, player: new Player(null) };
    GameConstants.PLAYER_PERSISTENCE.load(back.name).applyToPlayer(back.player);
    assert.equal(keysHeld(back.player).length, 2, `${way}: saved with both`);
    once({ killer: back, victim: f.victim }, way);
  }
});

/** The killer goes into an instance of their own while the victim is dying. */
function enterInstance({ killer, victim }) {
  Muspah.enter(killer.player);
  for (let i = 0; i < 3 && !killer.player.getPrivateArea(); i++) ticks(1);
  assert.ok(killer.player.getPrivateArea(), "in the instance");
  assert.equal(victim.player.isFinishingDeath(), true, "with the death still running");
}

test("with loot keys off, the loot and the bones lie in the open world for a killer who went into an instance", (t) => {
  const f = fight(t, { enabled: false });
  die(f.victim);
  enterInstance(f);
  ticks(8);
  assert.ok(f.killer.player.getPrivateArea(), "still in the instance as the death ended");
  assert.deepEqual(keysHeld(f.killer.player).flatMap(inside), [WHIP]);
  for (const id of [SCIMITAR, TWO_HANDED, BONES]) {
    const [entry, ...more] = floor(f.killer.name).filter((other) => other.getItem().getId() === id);
    assert.equal(more.length, 0);
    assert.ok(entry && !entry.getPrivateArea(), `${id} in the open world`);
    assert.deepEqual([entry.getPosition().getX(), entry.getPosition().getY()], edge.slice(0, 2));
  }
  once(f, "instance");
});

test("a Bounty Hunter killer who takes the Exit gate before the death ends gets both keys", (t) => {
  const f = fight(t, { at: [3412, 4063, 0] });
  die(f.victim);
  exitArena({ player: f.killer.player, location: new core.Location(3413, 4063, 0) });
  assert.equal(f.killer.player.getLocation().getX(), 3417, "in the fort");
  assert.equal(f.victim.player.isFinishingDeath(), true, "with the death still running");
  ticks(8);
  assert.equal(keysHeld(f.killer.player).length, 2);
  once(f, "Bounty Hunter");
});

test("a full inventory drops the keys where the victim died, for the killer to pick up, wherever the killer went", (t) => {
  const f = fight(t);
  for (let i = 0; i < 28; i++) f.killer.player.getInventory().setItem(i, new core.Item(RAKE, 1));
  die(f.victim);
  enterInstance(f);
  ticks(8);
  assert.ok(f.killer.player.getPrivateArea(), "still in the instance as the death ended");
  const keys = keysOnFloor(f.killer.name);
  assert.equal(keys.length, 2);
  for (const key of keys) {
    assert.deepEqual([key.getPosition().getX(), key.getPosition().getY()], edge.slice(0, 2));
    assert.ok(!key.getPrivateArea(), "in the open world");
  }
  assert.ok(f.killer.lines.includes("As your inventory is full, your loot key was dropped to the floor."), f.killer.lines.join(" / "));
  once(f, "full inventory");
});

test("a killer who is trading finds the keys where the victim died", (t) => {
  const f = fight(t, { killerAt: LUMBRIDGE });
  const partner = enter(t, LUMBRIDGE);
  const both = [f.killer.player, partner.player];
  for (const player of both) {
    const own = player.getTrading();
    own.button_delay.finished = own.request_delay.finished = () => true;
  }
  both[0].getTrading().requestTrade(both[1]);
  both[1].getTrading().requestTrade(both[0]);
  assert.equal(both[0].getStatus(), core.PlayerStatus.TRADING);
  die(f.victim);
  ticks(8);
  assert.equal(both[0].getStatus(), core.PlayerStatus.TRADING, "still trading");
  assert.equal(keysHeld(f.killer.player).length, 0);
  assert.equal(keysOnFloor(f.killer.name).length, 2);
  once(f, "trading");
});

test("five keys at most, the rest destroyed", (t) => {
  const f = fight(t);
  for (let i = 0; i < 4; i++) f.killer.player.getInventory().addItem(Keys.createKey([new core.Item(RAKE, 1)], i));
  die(f.victim);
  f.killer.player.moveTo(new core.Location(...LUMBRIDGE));
  ticks(8);
  assert.equal(keysHeld(f.killer.player).length, 5);
  assert.equal(copies(SCIMITAR, f.killer), 1, "their own new key comes first");
  assert.equal(copies(WHIP, f.killer, f.victim), 0);
});

test("a killer who died moments before gets no key: the held one is destroyed and the loot falls to the floor", (t) => {
  const f = fight(t);
  f.killer.player.getCombat().addDamage(f.victim.player, 99);
  f.killer.player.setHitpoints(0);
  ticks(2);
  die(f.victim);
  ticks(10);
  assert.equal(core.Wilderness.isIn(f.killer.player), false, "respawned outside the Wilderness");
  assert.equal(keysHeld(f.killer.player).length + keysOnFloor(f.killer.name).length, 0);
  assert.equal(copies(WHIP, f.killer, f.victim), 0);
  for (const id of [SCIMITAR, TWO_HANDED]) assert.equal(copies(id, f.killer, f.victim), 1, `one ${id}`);
});

test("a victim who dies outside the Wilderness makes no key, wherever the killer stands", (t) => {
  const f = fight(t, { at: LUMBRIDGE, killerAt: edge });
  die(f.victim);
  ticks(8);
  assert.equal(keysHeld(f.killer.player).length + keysOnFloor(f.killer.name).length, 0);
  for (const id of [SCIMITAR, TWO_HANDED]) assert.equal(copies(id, f.killer, f.victim), 1, `one ${id}`);
});

/** `attacker` lands a melee hit of `damage` on the victim, on the next tick. */
function hit(attacker, victim, damage) {
  victim.player.getCombat().getHitQueue().addPendingHit(new PendingHit(attacker.player, victim.player, CombatFactory.MELEE_COMBAT,
    { delay: 0, damage, rollAccuracy: false }), World.getProcessCycle() + 1);
  ticks(1);
  assert.ok(victim.player.isDyingReturn() || victim.player.getCombat().ticksSinceAttackBy(attacker.player) === 0, "the hit landed");
}

/** As `fight`, with no damage done yet, and a second attacker, both with loot keys on. */
function hunt(t) {
  const f = fight(t);
  f.victim.player.getCombat().clearDamageMap();
  f.finisher = enter(t, edge);
  Keys.setLootKeysEnabled(f.finisher.player, true);
  return f;
}
const away = (client) => client.player.moveTo(new core.Location(...LUMBRIDGE));
const loot = (client) => keysHeld(client.player).map((key) => inside(key).sort());
const BOTH = [[TWO_HANDED, SCIMITAR].sort(), [WHIP]];
const onFloor = (client) => floor(client.name).map((entry) => entry.getItem().getId()).filter((id) => [SCIMITAR, TWO_HANDED].includes(id)).sort();

// 100 ticks is the last on which their damage still counts for the kill.
for (const [gone, eligible] of [[5, true], [30, true], [31, false], [100, false]]) {
  test(`the top damager's last hit was ${gone} ticks before the killing blow: the keys go to ${eligible ? "them" : "the finisher"}`, (t) => {
    const f = hunt(t);
    hit(f.killer, f.victim, 60);
    away(f.killer);
    ticks(gone - 1);
    hit(f.finisher, f.victim, 99);
    ticks(8);
    assert.deepEqual(loot(eligible ? f.killer : f.finisher), BOTH);
    assert.deepEqual(loot(eligible ? f.finisher : f.killer), []);
    for (const id of [WHIP, SCIMITAR, TWO_HANDED]) assert.equal(copies(id, f.killer, f.finisher, f.victim), 1, `one ${id}`);
  });

  // Over 30 seconds (50 ticks) after the last fight with a player it is a PvM death (docs/items-kept-on-death.md, Long after the last fight).
  const pvm = gone > 50;
  test(`the same ${gone} ticks with nobody else in the fight: ${eligible ? "they get the keys" : `the held key is lost, and the loot ${pvm ? "is in the victim's grave" : "lies where the victim died"}`}`, (t) => {
    const f = hunt(t);
    hit(f.killer, f.victim, 60);
    away(f.killer);
    ticks(gone);
    f.victim.player.setHitpoints(0); // dies at once, not on the next tick
    ticks(9);
    assert.deepEqual(loot(f.killer), eligible ? BOTH : []);
    assert.deepEqual(onFloor(f.killer), eligible || pvm ? [] : BOTH[0]);
    const grave = (f.victim.player.getAttribute("gravestones:grave")?.items ?? []).map((item) => item.id).sort();
    assert.deepEqual(grave, pvm ? BOTH[0] : []);
    assert.equal(copies(WHIP, f.killer, f.finisher, f.victim), eligible ? 1 : 0);
    assert.equal(keysOnFloor(f.killer.name).length, 0);
  });
}

test("a hit of 0 keeps the top damager in the fight", (t) => {
  const f = hunt(t);
  hit(f.killer, f.victim, 60);
  ticks(20);
  hit(f.killer, f.victim, 0);
  away(f.killer);
  ticks(20);
  hit(f.finisher, f.victim, 99);
  ticks(8);
  assert.deepEqual(loot(f.killer), BOTH);
  assert.deepEqual(loot(f.finisher), []);
});

test("a finisher with loot keys off, or an Ironman, gets the held key only; the loot is the top damager's, on the floor", (t) => {
  for (const kind of ["off", "ironman"]) {
    const f = hunt(t);
    if (kind === "off") Keys.setLootKeysEnabled(f.finisher.player, false);
    else f.finisher.player.setAttribute("ironman:mode", "ironman");
    hit(f.killer, f.victim, 60);
    away(f.killer);
    ticks(35);
    hit(f.finisher, f.victim, 99);
    ticks(8);
    assert.deepEqual(loot(f.finisher), [[WHIP]], kind);
    assert.deepEqual(loot(f.killer), [], kind);
    assert.deepEqual(onFloor(f.killer), BOTH[0], kind);
  }
});

test("with both attackers gone for more than 30 ticks nobody gets a key", (t) => {
  const f = hunt(t);
  hit(f.killer, f.victim, 60);
  hit(f.finisher, f.victim, 10);
  away(f.killer);
  away(f.finisher);
  ticks(35);
  die(f.victim);
  ticks(8);
  assert.deepEqual([...loot(f.killer), ...loot(f.finisher)], []);
  assert.deepEqual(onFloor(f.killer), BOTH[0]);
  assert.equal(copies(WHIP, f.killer, f.finisher, f.victim), 0);
});

test("a killer who teleports away on the tick their killing hit lands gets both keys", (t) => {
  const f = hunt(t);
  TeleportHandler.teleport(f.killer.player, new core.Location(...LUMBRIDGE), TeleportType.NORMAL, false);
  let left = 0;
  while (core.Wilderness.isIn(f.killer.player) && left < 10) { ticks(1); left++; }
  assert.ok(left < 10);
  // The same again, with the hit landing on the tick they arrive.
  const g = hunt(t);
  TeleportHandler.teleport(g.killer.player, new core.Location(...LUMBRIDGE), TeleportType.NORMAL, false);
  ticks(left - 1);
  assert.equal(core.Wilderness.isIn(g.killer.player), true, "not gone yet");
  hit(g.killer, g.victim, 99);
  assert.equal(core.Wilderness.isIn(g.killer.player), false, "gone on that tick");
  ticks(8);
  assert.deepEqual(loot(g.killer), BOTH);
  once(g, "teleport");
});

test("a departed top damager's burn deals the last damage: the keys go to the one still fighting", (t) => {
  const f = hunt(t);
  hit(f.killer, f.victim, 60);
  PM.emitCustomEvent("combat:burn", { attacker: f.killer.player, target: f.victim.player, damage: 20 });
  away(f.killer);
  ticks(34);
  hit(f.finisher, f.victim, 1);
  f.victim.player.setHitpoints(1);
  for (let i = 0; i < 5 && !f.victim.player.isDyingReturn(); i++) ticks(1);
  assert.equal(f.victim.player.isFinishingDeath(), true, "the burn killed them");
  ticks(8);
  assert.deepEqual(loot(f.finisher), BOTH);
  assert.deepEqual(loot(f.killer), []);
});

/** `client` starts a teleport, and poison kills them `after` ticks into it. */
function poisonedMidTeleport(client, after, to = LUMBRIDGE) {
  const { player } = client;
  TeleportHandler.teleport(player, new core.Location(...to), TeleportType.NORMAL, false);
  ticks(after - 1);
  player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(99, core.HitMask.GREEN)]);
  ticks(1);
  assert.equal(player.isFinishingDeath(), true, "dying");
  assert.equal(player.getLocation().getY() === to[1], false, "before the landing");
}

for (const after of [1, 2]) {
  test(`a victim whom poison kills ${after} tick${after > 1 ? "s" : ""} into a teleport dies where they fell: the killer gets both keys`, (t) => {
    const f = fight(t);
    poisonedMidTeleport(f.victim, after);
    for (let i = 0; i < 4; i++) {
      assert.deepEqual([f.victim.player.getLocation().getX(), f.victim.player.getLocation().getY()], edge.slice(0, 2), `tick ${i}`);
      assert.equal(f.victim.player.getMovementQueue().isMovementBlocked(), true, "held by the death");
      ticks(1);
    }
    ticks(5);
    assert.equal(keysHeld(f.killer.player).length, 2);
    once(f, "mid-teleport");
    const { player } = f.victim;
    assert.equal(player.isTeleportingReturn(), false);
    assert.equal(player.getMovementQueue().isMovementBlocked(), false, "free after the respawn");
    assert.equal(player.getHitpoints(), 99);
  });
}

test("outside the Wilderness, a player whom poison kills mid-teleport has their grave where they fell", (t) => {
  const victim = enter(t, [3222, 3230, 0]);
  victim.player.setSkullTimer(0);
  victim.player.getInventory().adds(SCIMITAR, 1);
  for (const id of [WHIP, TWO_HANDED, 1163, 1127]) victim.player.getInventory().adds(id, 1);
  poisonedMidTeleport(victim, 2, [3100, 3490, 0]);
  ticks(9);
  const grave = victim.player.getAttribute("gravestones:grave");
  assert.ok(grave?.items?.length, "a grave");
  const at = grave.location ?? grave;
  assert.deepEqual([at.x, at.y], [3222, 3230], JSON.stringify(grave).slice(0, 200));
});
