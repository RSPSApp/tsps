// Run after `yarn build`: node --test tests/deadman-pvp-brackets-safezones.test.cjs
// Permanent Deadman PvP (Wiki: Deadman Mode): combat brackets 3-75 / 76-85 / 86-126, 100,000 alchemy risk to attack,
// a 5-minute skull anywhere, guarded towns nobody can be attacked in, and guards on a skulled player inside one.
// Real engine: every plugin loaded as a Deadman world, real Players, the canonical attack policy and skull path.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("deadman-pvp");
require("./helpers/deadman-on.cjs");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { GameConstants } = require("../dist/game/GameConstants");

let core;
let I;
let serial = 9100;
const PROTECTION_END = "deadman:protection-end-online";
const OPEN_GROUND = [3100, 3250]; // Draynor, outside every guarded town
const VARROCK_SQUARE = [3213, 3428];
const WILDERNESS = [3100, 3600];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** A real Player: past protection, a gear set worth >= 100,000 alchemy value, at [x, y]. */
function fighter(t, [x, y], { combat = 3, risk = true, protection = false } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(serial++); p.setUsername(`dmm${serial}`); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(x, y, 0));
  p.setProfile?.("deadman");
  p.setAttribute(PROTECTION_END, protection ? 1e12 : 0);
  if (combat > 3) for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS]) p.getSkillManager().setMaxLevel(skill, combat, true);
  if (risk) p.getInventory().setItem(0, new core.Item(I.ABYSSAL_WHIP, 1)); // 72,000 alchemy value each
  if (risk) p.getInventory().setItem(1, new core.Item(I.ABYSSAL_WHIP, 1));
  t.after(() => { core.TaskManager.cancelTasks(p); p.setRegistered(false); });
  return p;
}

const verdict = (a, b) => CombatFactory.canAttackByPolicy(a, b);

test("the world is claimed as the deadman profile", () => assert.equal(GameConstants.WORLD_PROFILE, "deadman"));

test("same bracket, enough risk, open ground: the attack is allowed", (t) => {
  const a = fighter(t, OPEN_GROUND), b = fighter(t, OPEN_GROUND);
  assert.equal(verdict(a, b), core.CanAttackResponse.CAN_ATTACK);
});

test("brackets 3-75, 76-85 and 86-126 never fight each other", (t) => {
  const low = fighter(t, OPEN_GROUND, { combat: 3 });
  const mid = fighter(t, OPEN_GROUND, { combat: 70 });
  const high = fighter(t, OPEN_GROUND, { combat: 99 });
  const mid2 = fighter(t, OPEN_GROUND, { combat: 70 });
  assert.ok(low.getSkillManager().getCombatLevel() <= 75);
  assert.ok(mid.getSkillManager().getCombatLevel() >= 76 && mid.getSkillManager().getCombatLevel() <= 85, "setup: the middle bracket");
  assert.ok(high.getSkillManager().getCombatLevel() >= 86, "setup: the top bracket");
  assert.equal(verdict(low, mid), core.CanAttackResponse.CANT_ATTACK_IN_AREA);
  assert.equal(verdict(mid, high), core.CanAttackResponse.CANT_ATTACK_IN_AREA);
  assert.equal(verdict(high, low), core.CanAttackResponse.CANT_ATTACK_IN_AREA);
  assert.equal(verdict(mid, mid2), core.CanAttackResponse.CAN_ATTACK);
});

test("the attacker must risk 100,000 in alchemy value", (t) => {
  const poor = fighter(t, OPEN_GROUND, { risk: false }), rich = fighter(t, OPEN_GROUND);
  assert.equal(verdict(poor, rich), core.CanAttackResponse.CANT_ATTACK_IN_AREA);
  poor.getInventory().setItem(0, new core.Item(I.ABYSSAL_WHIP, 1));
  assert.equal(verdict(poor, rich), core.CanAttackResponse.CANT_ATTACK_IN_AREA, "72,000 is short");
  poor.getInventory().setItem(1, new core.Item(I.ABYSSAL_WHIP, 1));
  assert.equal(verdict(poor, rich), core.CanAttackResponse.CAN_ATTACK, "144,000 is enough");
  assert.equal(verdict(rich, poor), core.CanAttackResponse.CAN_ATTACK);
});

/** Both players in the activity's own instance, made as the game makes it: a real raid or match, opened by no plugin. */
const SAFE_ACTIVITIES = {
  "Chambers of Xeric"(t, players) {
    const { Raid } = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
    const { Party } = require("../plugins/minigames/cox/Parties.ChambersOfXeric");
    const party = Object.assign(new Party(players[0], { key: "x", name: "x", ranks: null, members: players }), {
      isLeader: () => true, members: () => players, channel: () => null,
    });
    const raid = party.raid = new Raid(party);
    raid.build();
    t.after(() => raid.destroy("empty"));
    return raid.map;
  },
  "Theatre of Blood"(t, players) {
    const { Raid } = require("../plugins/minigames/tob/RaidState.TheatreOfBlood");
    return new Raid({ leader: players[0], members: players, mode: "normal" }).area;
  },
  "Tombs of Amascut"(t, players) {
    const party = require("../plugins/minigames/toa/Parties.TombsOfAmascut").createParty(players[0]);
    party.players.push(players[1]);
    const raid = require("../plugins/minigames/toa/RaidState.TombsOfAmascut").begin(players[0]);
    t.after(() => raid.dispose());
    return raid.area;
  },
  "The Fractured Archive"(t, players) {
    const party = require("../plugins/minigames/tfa/Parties.FracturedArchive").create(players[0]);
    party.members.push(players[1]);
    const raid = require("../plugins/minigames/tfa/RaidState.FracturedArchive").begin(players[0]);
    raid.add(players[1]);
    t.after(() => raid.dispose());
    return raid.area;
  },
  "Barbarian Assault"() {
    const { MatchArea } = require("../plugins/minigames/barbarianassault/Match.BarbarianAssault");
    return new MatchArea({ onPlayerEnter() {}, onPlayerLeave() {}, processOnce() {}, updateHud() {} });
  },
};

for (const [name, open] of Object.entries(SAFE_ACTIVITIES)) {
  test(`nobody can attack another player inside ${name}; outside it they can again`, (t) => {
    const a = fighter(t, OPEN_GROUND), b = fighter(t, OPEN_GROUND);
    assert.equal(verdict(a, b), core.CanAttackResponse.CAN_ATTACK, "before going in");
    const area = open(t, [a, b]);
    for (const p of [a, b]) area.enter(p);
    assert.ok(a.getPrivateArea() === area && b.getPrivateArea() === area, "setup: both are inside");
    assert.equal(verdict(a, b), core.CanAttackResponse.CANT_ATTACK_IN_AREA);
    assert.equal(verdict(b, a), core.CanAttackResponse.CANT_ATTACK_IN_AREA);
    for (const p of [a, b]) { area.leave(p, false); p.setLocation(new core.Location(...OPEN_GROUND, 0)); }
    assert.equal(verdict(a, b), core.CanAttackResponse.CAN_ATTACK, "back outside");
  });
}

test("the raids' and Barbarian Assault's lobbies and entrances, and another instance, stay open to attack", (t) => {
  const outside = {
    "Mount Quidamortem": [1246, 3558], "Ver Sinhaza": [3665, 3219], "the Tombs' lobby": [3359, 9113],
    "the Barbarian Outpost": [2534, 3572], "Barbarian Assault's waiting rooms": [2592, 5270],
  };
  for (const [name, at] of Object.entries(outside)) {
    assert.equal(verdict(fighter(t, at), fighter(t, at)), core.CanAttackResponse.CAN_ATTACK, name);
  }
  const a = fighter(t, OPEN_GROUND), b = fighter(t, OPEN_GROUND);
  const area = new core.PrivateArea([new core.Boundary(3090, 3110, 3240, 3260, 0)]);
  for (const p of [a, b]) area.enter(p);
  assert.equal(verdict(a, b), core.CanAttackResponse.CAN_ATTACK, "an instance of something else");
});

test("protection stops attacks from and at the protected player", (t) => {
  const safe = fighter(t, OPEN_GROUND, { protection: true }), other = fighter(t, OPEN_GROUND);
  assert.equal(verdict(safe, other), core.CanAttackResponse.CANT_ATTACK_IN_AREA);
  assert.equal(verdict(other, safe), core.CanAttackResponse.CANT_ATTACK_IN_AREA);
});

test("nobody in a guarded town can be attacked, nor attack, and nobody outside can reach in", (t) => {
  const inside = fighter(t, VARROCK_SQUARE), inside2 = fighter(t, VARROCK_SQUARE), outside = fighter(t, OPEN_GROUND);
  assert.equal(verdict(inside, inside2), core.CanAttackResponse.CANT_ATTACK_IN_AREA);
  assert.equal(verdict(outside, inside), core.CanAttackResponse.CANT_ATTACK_IN_AREA);
  assert.equal(verdict(inside, outside), core.CanAttackResponse.CANT_ATTACK_IN_AREA);
  assert.equal(verdict(outside, fighter(t, OPEN_GROUND)), core.CanAttackResponse.CAN_ATTACK);
});

test("a refused attack into or out of a guarded town says why (Wiki: Guard (Deadman Mode), trivia)", (t) => {
  const inside = fighter(t, VARROCK_SQUARE), outside = fighter(t, OPEN_GROUND);
  for (const [from, to] of [[outside, inside], [inside, outside]]) {
    assert.equal(verdict(from, to), core.CanAttackResponse.CANT_ATTACK_IN_AREA);
    assert.equal(CombatFactory.takePluginDenialMessage(from), "The guards might get annoyed at you if you did that here.");
  }
  const open = fighter(t, OPEN_GROUND);
  assert.equal(verdict(outside, open), core.CanAttackResponse.CAN_ATTACK);
  assert.equal(CombatFactory.takePluginDenialMessage(outside), null, "no line when the attack is allowed");
});

test("Rooftop Agility Courses (plane 3) inside a town are no safezone (Wiki: Town protection)", (t) => {
  const Safezones = require("../plugins/modes/deadman/Safezones.DeadmanMode");
  const at = (x, y, z) => Safezones.zoneAt(new core.Location(x, y, z))?.name ?? null;
  assert.deepEqual([at(3220, 3414, 3), at(3036, 3342, 3), at(2671, 3299, 3)], [null, null, null], "Varrock, Falador and Ardougne rooftop tiles");
  assert.equal(at(3220, 3414, 0), "Varrock", "the street below is still guarded");
  assert.equal(at(3213, 3428, 0), "Varrock");
  const roof = fighter(t, OPEN_GROUND), other = fighter(t, OPEN_GROUND);
  roof.setLocation(new core.Location(3220, 3414, 3));
  other.setLocation(new core.Location(3221, 3414, 3));
  assert.equal(verdict(roof, other), core.CanAttackResponse.CAN_ATTACK, "two players on the Varrock rooftops can fight");
});

test("the Wilderness boundary and level range do not decide a Deadman fight", (t) => {
  // Same bracket (76-85) but a level apart is allowed even in Wilderness level 1; one side outside it is allowed too.
  const a = fighter(t, WILDERNESS, { combat: 99 }), b = fighter(t, WILDERNESS, { combat: 90 });
  assert.equal(verdict(a, b), core.CanAttackResponse.CAN_ATTACK);
  assert.equal(verdict(a, fighter(t, OPEN_GROUND, { combat: 99 })), core.CanAttackResponse.CAN_ATTACK);
});

test("attacking anywhere gives a 5-minute skull, restarted by the next attack", (t) => {
  const a = fighter(t, OPEN_GROUND), b = fighter(t, OPEN_GROUND);
  CombatFactory.handleSkull(a, b);
  assert.equal(a.getSkullTimer(), core.Misc.getTicks(5 * 60));
  a.setSkullTimer(100);
  const c = fighter(t, OPEN_GROUND);
  CombatFactory.handleSkull(a, c);
  assert.equal(a.getSkullTimer(), core.Misc.getTicks(5 * 60), "attacking while skulled restarts it");
  assert.equal(b.isSkulled(), false);
});

test("a skulled player in a guarded town is hit by a guard and frozen by a Wizguard; leaving ends it", (t) => {
  const p = fighter(t, VARROCK_SQUARE);
  const max = p.getSkillManager().getMaxLevel(core.Skill.HITPOINTS);
  CombatFactory.skull(p, require("../dist/game/model/SkullType").SkullType.WHITE_SKULL, 300);
  const hp = () => p.getHitpoints();
  const start = hp();
  for (let tick = 0; tick < 4; tick++) { PM.emitPlayerProcess({ player: p }); core.World.process?.call?.(core.World); core.TaskManager.process(); }
  const state = require("../plugins/modes/deadman/Safezones.DeadmanMode")._test.states.get(p);
  assert.ok(state?.guard, "a guard spawned on the skulled player");
  assert.ok(p.getTimers().has(core.TimerKey.FREEZE), "a Wizguard froze them");
  assert.ok(state.hits >= 1, `guard hit (${state.hits}), hp ${start} -> ${hp()} of ${max}`);
  p.setLocation(new core.Location(...OPEN_GROUND, 0));
  PM.emitPlayerProcess({ player: p });
  assert.equal(require("../plugins/modes/deadman/Safezones.DeadmanMode")._test.states.has(p), false, "the guards stop as they leave");
});

test("a login shows the towns' own guards, which only a skulled player inside the town can attack", (t) => {
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const { NPCOptionPacketListener } = require("../dist/net/packet/impl/NPCOptionPacketListener");
  const p = fighter(t, VARROCK_SQUARE);
  const guard = new NPC(6708, new core.Location(VARROCK_SQUARE[0] + 1, VARROCK_SQUARE[1], 0)); // deadman_guard_varrock
  core.World.getNpcs().add(guard);
  t.after(() => core.World.getNpcs().remove(guard));
  const option = () => guard.getCurrentDefinition(p)?.getActions?.()?.[1] ?? null;
  assert.equal(option(), null, "no guard is there while the varbit is 0");

  PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false });
  assert.equal(p.getPacketSender().getVarbit(12425), 1);
  assert.equal(option(), "Attack");
  const messages = [];
  t.mock.method(p, "sendMessage", (text) => { messages.push(String(text)); return p; });
  /** The real Attack click, and the combat tick that follows it. */
  const attack = () => {
    messages.length = 0;
    p.getCombat().reset();
    new NPCOptionPacketListener().executeOption(p, guard.getIndex(), 2);
    core.World.processCycle++; // one combat pass a tick
    p.getCombat().preMovementProcess();
    const fighting = p.getCombat().getTarget() === guard;
    p.getCombat().reset();
    return { fighting, refused: messages.includes("You probably don't want to do that.") };
  };
  assert.deepEqual(attack(), { fighting: false, refused: true }, "unskulled");
  CombatFactory.skull(p, require("../dist/game/model/SkullType").SkullType.WHITE_SKULL, 300);
  assert.deepEqual(attack(), { fighting: true, refused: false }, "skulled, in the town");
  p.setLocation(new core.Location(...OPEN_GROUND, 0));
  guard.setLocation(new core.Location(OPEN_GROUND[0] + 1, OPEN_GROUND[1], 0));
  assert.deepEqual(attack(), { fighting: false, refused: true }, "skulled, outside it");
});

test("a kill in single combat gives the killer 1 minute grace; attacking, dying or logging out ends it", (t) => {
  const killer = fighter(t, OPEN_GROUND), victim = fighter(t, OPEN_GROUND), third = fighter(t, OPEN_GROUND);
  PM.emitPlayerDeath({ player: victim, killer, handled: false });
  assert.equal(verdict(third, killer), core.CanAttackResponse.CANT_ATTACK_IN_AREA, "grace");
  assert.equal(verdict(killer, third), core.CanAttackResponse.CAN_ATTACK, "grace does not stop the killer attacking");
  CombatFactory.handleSkull(killer, third);
  assert.equal(verdict(third, killer), core.CanAttackResponse.CAN_ATTACK, "attacking ends it");
  PM.emitPlayerDeath({ player: victim, killer: third, handled: false });
  assert.equal(verdict(killer, third), core.CanAttackResponse.CANT_ATTACK_IN_AREA);
  PM.emitPlayerDeath({ player: third, killer: victim, handled: false });
  assert.equal(verdict(killer, third), core.CanAttackResponse.CAN_ATTACK, "dying ends it");
  PM.emitPlayerDeath({ player: victim, killer, handled: false });
  assert.ok(killer.getAttribute("deadman:grace-until") > 0, "setup: grace granted");
  PM.emitPlayerLogout({ player: killer, username: killer.getUsername() });
  assert.equal(killer.getAttribute("deadman:grace-until"), 0);
  assert.equal(verdict(third, killer), core.CanAttackResponse.CAN_ATTACK, "logging out ends it");
});

test("teleporting away ends the kill grace; walking, an entrance's move and a refused teleport do not", async (t) => {
  const { ClientConnection } = require("../dist/net/NetworkBuilder");
  const killer = fighter(t, OPEN_GROUND), victim = fighter(t, OPEN_GROUND), third = fighter(t, OPEN_GROUND);
  const messages = [];
  t.mock.method(killer, "sendMessage", (text) => { messages.push(String(text)); });
  const TABLET = I.VARROCK_TELEPORT;
  killer.getInventory().setItem(2, new core.Item(TABLET, 2));
  const connection = new ClientConnection({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
  connection.player = killer;
  const tick = (n) => { for (let i = 0; i < n; i++) { core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff; core.TaskManager.process(); } };
  const breakTablet = async () => {
    await connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, itemId: TABLET, slot: 2, option: "Break", optionIndex: 1 }]);
    connection.processTurnPackets();
  };
  const graced = () => verdict(third, killer) === core.CanAttackResponse.CANT_ATTACK_IN_AREA;

  PM.emitPlayerDeath({ player: victim, killer, handled: false });
  assert.ok(graced(), "setup: grace granted");
  killer.getMovementQueue().walkStep(1, 0);
  killer.getMovementQueue().process();
  assert.notEqual(killer.getLocation().getX(), OPEN_GROUND[0], "setup: walked a step");
  assert.ok(graced(), "walking keeps it");
  killer.moveTo(new core.Location(OPEN_GROUND[0] + 5, OPEN_GROUND[1], 0));
  killer.needsPlacement = false; // the player update clears it
  assert.ok(graced(), "a ladder's or an instance entrance's move keeps it");

  t.mock.method(killer.getCombat(), "ticksSinceAttacked", () => 0);
  await breakTablet();
  tick(10);
  assert.match(messages.at(-1), /^You must be out of combat for another/);
  assert.equal(killer.getInventory().getAmount(TABLET), 2);
  assert.ok(graced(), "a refused teleport keeps it");

  killer.getCombat().ticksSinceAttacked.mock.restore();
  await breakTablet();
  assert.equal(killer.isTeleportingReturn(), true, "setup: the tablet starts the teleport");
  tick(10);
  assert.notEqual(killer.getLocation().getX(), OPEN_GROUND[0] + 5, "setup: landed elsewhere");
  // Varrock is a guarded town: back on open ground, only the grace could still refuse the attack.
  killer.setLocation(new core.Location(...OPEN_GROUND, 0));
  assert.equal(verdict(third, killer), core.CanAttackResponse.CAN_ATTACK, "teleporting away ends it");
});

test("the skull counts down, but stands still in an instance and after a minute on one tile", (t) => {
  const p = fighter(t, OPEN_GROUND);
  CombatFactory.skull(p, require("../dist/game/model/SkullType").SkullType.WHITE_SKULL, 600);
  const start = p.getSkullTimer();
  p.processSkullTimer();
  assert.equal(p.getSkullTimer(), start - 1, "ticks down while it has just arrived");
  let cycle = core.World.getProcessCycle();
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  for (let i = 0; i < 100; i++, cycle++) p.processSkullTimer();
  const held = p.getSkullTimer();
  p.processSkullTimer();
  assert.equal(p.getSkullTimer(), held, "held after standing still");
  p.setLocation(new core.Location(OPEN_GROUND[0] + 1, OPEN_GROUND[1], 0));
  p.processSkullTimer();
  assert.equal(p.getSkullTimer(), held - 1, "moving resumes it");
  t.mock.method(p, "getPrivateArea", () => ({ countsAsMainWorld: () => false }));
  p.processSkullTimer();
  assert.equal(p.getSkullTimer(), held - 1, "held in an instance");
});

test("stillness from an earlier skull does not hold a new one", (t) => {
  const p = fighter(t, OPEN_GROUND);
  const Skull = require("../dist/game/model/SkullType").SkullType.WHITE_SKULL;
  let cycle = core.World.getProcessCycle();
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  CombatFactory.skull(p, Skull, 600);
  p.processSkullTimer(); // first skull sighting, on this tile
  cycle += 1000; // the skull ran out long ago; the same player skulls again on the same tile
  CombatFactory.skull(p, Skull, 600);
  const start = p.getSkullTimer();
  p.processSkullTimer();
  assert.equal(p.getSkullTimer(), start - 1, "a fresh skull counts down");
});
