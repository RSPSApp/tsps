// Run after `yarn build`: node --test tests/combat-attack-aggro.test.cjs
//
// The Wiki makes on-click hostility the Killerwatt's own (Killerwatt#Strategy): once clicked it
// grows limbs and turns on the player, so it follows a player who walks away before a hit lands.
// Other monsters keep the ordinary hit-based retaliation, and a refused attack (Slayer, area)
// must not turn it.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const Killerwatt = require("../plugins/npcs/Killerwatt.plugin");

const core = PluginManager.getCoreApi();
let attackOption = null;

before(() => {
  Killerwatt.register({
    core,
    onCombatHitDamage() {},
    onNpcAttackOption(handler) { attackOption = handler; },
  });
});

function player() {
  return { isPlayer: () => true, getAsPlayer: () => player };
}

function killerwatt(id = 470) {
  const self = {
    id,
    target: null,
    attacks: 0,
    getId: () => self.id,
    getCombat: () => ({
      getTarget: () => self.target,
      attack: (who) => { self.target = who; self.attacks++; },
    }),
  };
  return self;
}

function allowed(response) {
  const original = core.CombatFactory.canAttackPermission;
  const getMethod = core.CombatFactory.getMethod;
  core.CombatFactory.getMethod = () => null;
  core.CombatFactory.canAttackPermission = () => response;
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
