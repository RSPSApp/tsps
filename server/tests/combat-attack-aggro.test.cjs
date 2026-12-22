// Run after `yarn build`: node --test tests/combat-attack-aggro.test.cjs
//
// The Wiki makes on-click hostility the Killerwatt's own (Killerwatt#Strategy): once clicked it
// grows limbs and turns on the player, so it follows a player who walks away before a hit lands.
// Other monsters keep the ordinary hit-based retaliation, and a refused attack (Slayer, area)
// must not turn it.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Killerwatt = require("../plugins/npcs/Killerwatt.plugin");

const core = PluginManager.getCoreApi();
let attackOption = null;
let logout = null;
let permissionArgs = null;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  Killerwatt.register({
    core,
    onCombatHitDamage() {},
    onNpcAttackOption(handler) { attackOption = handler; },
    onPlayerLogout(handler) { logout = handler; },
    onPlayerDeath() {},
    onNpcDeath() {},
    registerArea() {},
    registerNpcCombatMethodProvider() {},
  });
});

function player(distance = 1) {
  const self = {
    isPlayer: () => true,
    getAsPlayer: () => self,
    getLocation: () => ({ getZ: () => 0, getDistance: () => distance }),
  };
  return self;
}

function killerwatt(id = 470) {
  const flags = new Set();
  const self = {
    id,
    target: null,
    attacks: 0,
    flags,
    getId: () => self.id,
    getLocation: () => ({ getZ: () => 0, getDistance: (other) => other?.getDistance?.() ?? 0 }),
    getSpawnPosition: () => ({ getZ: () => 0, getDistance: (other) => other?.getDistance?.() ?? 0 }),
    setFlag: (flag) => flags.add(flag),
    removeFlag: (flag) => flags.delete(flag),
    getCombat: () => ({
      getTarget: () => self.target,
      attack: (who) => { self.target = who; self.attacks++; },
      reset: () => { self.target = null; },
    }),
  };
  return self;
}

function allowed(response) {
  const original = core.CombatFactory.canAttackPermission;
  const getMethod = core.CombatFactory.getMethod;
  core.CombatFactory.getMethod = () => null;
  core.CombatFactory.canAttackPermission = (...args) => { permissionArgs = args; return response; };
  return () => {
    core.CombatFactory.canAttackPermission = original;
    core.CombatFactory.getMethod = getMethod;
  };
}

test("clicking a Killerwatt turns it on the player before any hit lands", () => {
  const p = player(), npc = killerwatt();
  const restore = allowed(core.CanAttackResponse.CAN_ATTACK);
  try { attackOption({ player: p, npc }); } finally { restore(); }
  assert.equal(npc.attacks, 1);
  assert.equal(npc.getCombat().getTarget(), p);
});

test("the click permission check does not pass the combat method", () => {
  const p = player(), npc = killerwatt();
  const restore = allowed(core.CanAttackResponse.CAN_ATTACK);
  try { attackOption({ player: p, npc }); } finally { restore(); }
  assert.equal(permissionArgs.length, 2, "method omitted so canCast cannot send its refusal twice");
});

test("a refused attack does not turn it", () => {
  const p = player(), npc = killerwatt();
  const restore = allowed(core.CanAttackResponse.CANT_ATTACK_IN_AREA);
  try { attackOption({ player: p, npc }); } finally { restore(); }
  assert.equal(npc.attacks, 0);
  assert.equal(npc.getCombat().getTarget(), null);
});

test("another monster and a Killerwatt already fighting someone are left alone", () => {
  const p = player();
  const other = killerwatt(1);
  const restore = allowed(core.CanAttackResponse.CAN_ATTACK);
  try { attackOption({ player: p, npc: other }); } finally { restore(); }
  assert.equal(other.attacks, 0, "only Killerwatts engage on click");

  const busy = killerwatt();
  busy.target = player();
  const restoreBusy = allowed(core.CanAttackResponse.CAN_ATTACK);
  try { attackOption({ player: p, npc: busy }); } finally { restoreBusy(); }
  assert.equal(busy.attacks, 0, "a monster already fighting someone keeps its target");
});

test("a melee click starts a chase that holds the target; a ranged click adds no leash", () => {
  const p = player(1), npc = killerwatt();
  const getMethod = core.CombatFactory.getMethod;
  const restore = allowed(core.CanAttackResponse.CAN_ATTACK);
  core.CombatFactory.getMethod = () => ({ type: () => core.CombatType.MELEE });
  try { attackOption({ player: p, npc }); } finally {
    restore();
    core.CombatFactory.getMethod = getMethod;
  }
  assert.equal(npc.flags.has("combat:keep-target"), true, "the melee chase holds its target");

  const ranged = killerwatt();
  const restoreRanged = allowed(core.CanAttackResponse.CAN_ATTACK);
  try { attackOption({ player: p, npc: ranged }); } finally { restoreRanged(); }
  assert.equal(ranged.getCombat().getTarget(), p);
  assert.equal(ranged.flags.has("combat:keep-target"), false, "a ranged click gets core's own range");
});

test("logging out ends the Killerwatt chase for that player", () => {
  const p = player(1), npc = killerwatt();
  const restore = allowed(core.CanAttackResponse.CAN_ATTACK);
  try { attackOption({ player: p, npc }); } finally { restore(); }
  assert.equal(npc.getCombat().getTarget(), p);
  logout({ player: p });
  assert.equal(npc.flags.has("combat:keep-target"), false);
  assert.equal(npc.getCombat().getTarget(), null);
});
