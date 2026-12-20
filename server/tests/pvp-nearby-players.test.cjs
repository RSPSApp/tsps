// The PvP engine's after-kill nodes find the real players around a bot from the world's nearby players:
// a bot has no client, so its client-side local player list is always empty.
// Run: node --test tests/pvp-nearby-players.test.cjs

const assert = require("node:assert/strict");
const { test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();
const { bindServer } = require("../plugins/bots/bot-scripts/pvp/Game.BotScripts");
const { ReplenishAfterKillNode } = require("../plugins/bots/bot-scripts/pvp/ReplenishAfterKillNode.BotScripts");
const { PvpJumpKilledTargetNode } = require("../plugins/bots/bot-scripts/pvp/PvpJumpKilledTargetNode.BotScripts");

const Briefing = require("../plugins/bots/bot-scripts/Briefing.BotScripts");
const DamageMemory = require("../plugins/bots/bot-scripts/pvp/DamageMemory.BotScripts");

const bot = { name: "Pker 1", at: { x: 3100, y: 3530, z: 0 } };
const human = { name: "human", at: { x: 3103, y: 3531, z: 0 } };
const victim = { name: "Pker 2", at: { x: 3101, y: 3530, z: 0 } };
const fake = {
  localPlayers: () => [],
  nearbyPlayers: (who) => (who === bot ? [bot, human, victim] : []),
  self: () => bot,
  name: (who) => who.name,
  isPlayer: () => true,
  online: () => true,
  hitpoints: () => 50,
  instance: () => null,
  inLevelRange: () => true,
  location: (who) => who.at,
  target: (who) => (who === human ? victim : null),
  attacker: () => null,
  
  healthRatio: () => 1,
};

// The plan says which players are bots; the bot itself saw the human hit the victim.
Briefing.set("Pker 1", { bots: ["pker 1", "pker 2"] });
DamageMemory.note("Pker 2", "human", Date.now(), human);

test("restocking after a kill sees the real player close by", () => {
  bindServer(fake);
  try {
    assert.equal(new ReplenishAfterKillNode(new Map(), {}).findClosestRealLocalPlayer(bot), human);
  } finally {
    bindServer(null);
  }
});

test("after a kill it jumps the real player who was on its victim", () => {
  bindServer(fake);
  try {
    const node = new PvpJumpKilledTargetNode({ resolveTargetPlayer: () => victim, isValidTarget: () => true });
    const state = { pvp: { pjVictimUsername: "Pker 2" } };
    assert.equal(node.tryResolveImmediatePjFromKilledVictim(bot, state, Date.now()), human);
  } finally {
    bindServer(null);
  }
});

test("reviewing Smite never asks for an opponent's private Protect Item prayer", () => {
  require("./helpers/sdk-core.cjs");
  const { PvpCombatExecutionNode } = require("../plugins/bots/bot-scripts/pvp/PvpCombatExecutionNode.BotScripts");
  const state = { pvp: { smiteActive: true, smiteTargetUsername: human.name } };
  bindServer({ ...fake, equipment: () => [], prayerActive: () => assert.fail("private prayer read") });
  try {
    const node = new PvpCombatExecutionNode({});
    assert.equal(node.shouldSmite(state, human, { confidenceTier: 2 }, human.name), false);
    assert.equal(state.pvp.smiteActive, false);
  } finally {
    bindServer(null);
  }
});

test("combat support can keep running when an opponent's spells are private", () => {
  require("./helpers/sdk-core.cjs");
  const { PvpCombatExecutionNode } = require("../plugins/bots/bot-scripts/pvp/PvpCombatExecutionNode.BotScripts");
  const privateRead = () => assert.fail("opponent's private spell state");
  bindServer({ ...fake, equipment: () => [], weaponInterface: () => "CROSSBOW",
    casting: privateRead, teleblocked: privateRead, spellbook: () => "normal" });
  try {
    const state = { pvp: { profileId: "elite" } };
    assert.equal(new PvpCombatExecutionNode({}).resolveObservedTargetCombatType(state, human, 0), "ranged");
    assert.equal(new PvpJumpKilledTargetNode({}).shouldOpenWithTeleblock(bot, state, human), true);
  } finally {
    bindServer(null);
  }
});

test("a hybrid without runes keeps its attack turn instead of opening with an impossible freeze", t => {
  const { PvpFreezeAndKiteNode } = require("../plugins/bots/bot-scripts/pvp/PvpFreezeAndKiteNode.BotScripts");
  let checked;
  bindServer({
    ...fake, frozen: () => false, staffEquipped: player => player === bot,
    weaponInterface: () => "WHIP", spellbook: () => "normal", autocastSpell: () => null,
    canCast: (_, spell) => { checked = spell; return false; },
  });
  t.after(() => bindServer(null));
  const node = new PvpFreezeAndKiteNode({ getProfile: () => ({ id: "elite" }) });
  const result = node.tick({ player: bot, target: human, state: { pvp: {} }, nowMs: 1000 });
  assert.equal(checked, "Entangle");
  assert.equal(result.handled, false);
});
