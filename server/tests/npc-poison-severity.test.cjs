// Run after `yarn build`: node --test tests/npc-poison-severity.test.cjs
// Ordinary poisonous NPCs poison from the starting damage their Wiki page lists ("Poisonous: Yes (N)"),
// not the engine's one default of 6 a hit (severity 30). The generic NPC poison path emits
// "combat:npc-poison" with severity (five points per starting hit); the NpcPoison plugin answers it
// from its data file. Venom, unlisted NPCs and boss plugins' own answers are left alone.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { Location } = require("../dist/game/model/Location");
const DATA = require("../plugins/combat/data/npc-poison.json").npcs;
const Plugin = require("../plugins/combat/NpcPoison.plugin");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  Plugin.register(PluginManager.createApi("NpcPoisonTest"));
});

function eventFor(id, overrides = {}) {
  return {
    attacker: new NPC(id, new Location(3222, 3218, 0)),
    target: null,
    severity: 30,
    venomous: false,
    handled: false,
    ...overrides,
  };
}

function apply(id, overrides) {
  const event = eventFor(id, overrides);
  PluginManager.emitCustomEvent("combat:npc-poison", event);
  return event;
}

test("every listed id names the same cache monster and has a positive starting damage", () => {
  assert.ok(Object.keys(DATA).length > 0);
  for (const [id, row] of Object.entries(DATA)) {
    const definition = require("../dist/game/definition/NpcDefinition").NpcDefinition.forId(Number(id));
    assert.equal(String(definition.getName()).toLowerCase(), String(row.name).toLowerCase(), `name of ${id}`);
    assert.ok(Number.isInteger(row.damage) && row.damage > 0, `damage of ${id}`);
  }
});

test("listed poisonous monsters poison from their own starting damage, not the default 6", () => {
  assert.equal(apply(480).severity, 15, "cave slime starts at 3");
  assert.equal(apply(406).severity, 40, "cave crawler starts at 8");
  assert.equal(apply(6615).severity, 100, "Scorpia starts at 20");
  assert.equal(apply(239).severity, 30, "King Black Dragon poisons by its breath only and is not listed");
  assert.equal(apply(6102).severity, 55, "bush snake starts at 11");
});

test("a changed id whose cache name differs is left at the default", () => {
  const event = apply(480, {
    attacker: { getCurrentDefinition: () => ({ getId: () => 480, getName: () => "Goblin" }) },
  });
  assert.equal(event.severity, 30);
  assert.equal(apply(480, { attacker: {} }).severity, 30, "an attacker without a definition is left alone");
});

test("unlisted monsters, venom, handled events and another plugin's severity are left alone", () => {
  assert.equal(apply(7997).severity, 30, "an unlisted poisonous monster keeps the default");
  assert.equal(apply(480, { venomous: true, severity: 6 }).severity, 6, "venom keeps its starting damage");
  assert.equal(apply(480, { handled: true }).severity, 30, "a handled event is untouched");
  assert.equal(apply(480, { severity: 45 }).severity, 45, "a severity another plugin set is untouched");
});

test("Bryophyta poisons on members' worlds only", (t) => {
  const { WorldDefinition } = PluginManager.getCoreApi();
  let members = false;
  t.mock.method(WorldDefinition, "isMembersWorld", () => members);
  const free = apply(8195);
  assert.equal(free.handled, true, "no shared poison roll on a free world");
  members = true;
  const paid = apply(8195);
  assert.equal(paid.handled, false);
  assert.ok(paid.severity >= 30);
});
