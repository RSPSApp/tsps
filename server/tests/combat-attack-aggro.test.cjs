// Run after `yarn build`: node --test tests/combat-attack-aggro.test.cjs
//
// Starting an attack turns the monster on the player even if the player walks away before a
// hit lands. That is the Killerwatt melee break (Wiki, Killerwatt#Attacking): click it with a
// melee weapon, walk away, and it follows and engages with melee first.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { Combat } = require("../dist/game/content/combat/Combat");
const { CoordinateState } = require("../dist/game/entity/impl/npc/NPCMovementCoordinator");
const { Location } = require("../dist/game/model/Location");

function mobile(kind, name, { fightBack = true, coordinateState = CoordinateState.WANDERING, flags = new Set() } = {}) {
  const self = {
    isPlayer: () => kind === "player",
    isNpc: () => kind === "npc",
    getAsPlayer: () => self,
    getAsNpc: () => self,
    isMultiCombat: () => false,
    getOwner: () => null,
    getUsername: () => name,
    getDisplayName: () => name,
    getDueling: () => null,
    getArea: () => null,
    getPrivateArea: () => null,
    getLocation: () => new Location(3222, 3218, 0),
    getIndex: () => 0,
    isSpecialActivated: () => false,
    getTimers: () => ({ has: () => false }),
    isScriptedMovement: () => false,
    getDefinition: () => ({ doesFightBack: () => fightBack }),
    getMovementCoordinator: () => ({ getCoordinateState: () => coordinateState }),
    hasFlag: (flag) => flags.has(flag),
    setFollowing() {},
    interactionCleared() {},
    sendMessage() {},
    getMovementQueue: () => ({ reset() {}, endClickRunOverride() {}, size: () => 0, isMovings: () => false }),
    setMobileInteraction() {},
    setPositionToFace() {},
    performAnimation() {},
    getPacketSender: () => ({ sendConfig() {} }),
  };
  self.combat = new Combat(self);
  self.getCombat = () => self.combat;
  return self;
}

test("starting an attack turns the monster on the player before any hit lands", () => {
  const player = mobile("player", "You");
  const npc = mobile("npc", "Killerwatt");
  player.getCombat().attack(npc);
  assert.equal(npc.getCombat().getTarget(), player,
    "the monster follows the player even if the click is cancelled before it is reached");
});

test("a monster already fighting someone keeps its target", () => {
  const player = mobile("player", "You");
  const other = mobile("player", "Other");
  const npc = mobile("npc", "Killerwatt");
  npc.getCombat().setTarget(other);
  player.getCombat().attack(npc);
  assert.equal(npc.getCombat().getTarget(), other, "a click does not steal a single-way fight");
});

test("a retreating or non-retaliating monster is not turned by a click", () => {
  for (const options of [{ coordinateState: CoordinateState.RETREATING }, { flags: new Set(["combat:no-retaliate"]) }]) {
    const player = mobile("player", "You");
    const npc = mobile("npc", "Ent", options);
    player.getCombat().attack(npc);
    assert.equal(npc.getCombat().getTarget(), null, JSON.stringify(options));
  }
});
