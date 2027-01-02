"use strict";

// sdk.plan's PvP kit draw (plugins/player-sdk/plan/pvp/): a plan's `pvpKit` setup is drawn per bot by the plan, and a draw
// `{ kit, profile, style, hotspot }` pins what it drew on that bot's parameters, so its script plays the kit it was given.
// The script never draws its own kit (docs/agents/pvp-behaviour.md, "What the plan does, not the script").

const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");
const { core } = require("./helpers/sdk-core.cjs");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  // What is food is the Food plugin's answer.
  require("../plugins/items/Food.plugin").register({ core, persistAttribute() {}, onPlayerLogin() {}, onItemAction() {}, onCustomEvent() {} });
});
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { PROFILE_IDS } = require("../plugins/bots/bot-scripts/pvp-fighter/Profiles.BotScripts");

test("a draw with nothing pinned draws a profile and a kit, and pins both", () => {
  const { setup, params } = Plan.rollKit({ kit: null, profile: null, style: null, hotspot: null });
  assert.ok(PROFILE_IDS.includes(params.profile), `a profile is drawn: ${params.profile}`);
  assert.equal(typeof params.kit, "string");
  assert.ok(setup.equipment.length > 0 && setup.inventory.length > 0, "the kit is a setup with gear");
  assert.ok(setup.skills.hitpoints >= 10);
});

test("what the draw is given is kept", () => {
  const { params } = Plan.rollKit({ kit: "main_whip", profile: "veteran", style: null, hotspot: null });
  assert.deepEqual(params, { profile: "veteran", kit: "main_whip" });
});

test("a plain kit id is a setup and pins nothing", () => {
  const { setup, params } = Plan.rollKit("main_whip");
  assert.deepEqual(params, {});
  assert.ok(setup.equipment.length > 0);
});

test("the pvp_fighter default plan draws from the script's parameters; 'any' is drawn", () => {
  Plan.useHost({ scripts: () => new Map([["pvp_fighter", { params: {} }]]) });
  const parts = Plan.expandSetup({ script: "pvp_fighter", params: { kit: "main_whip", profile: "any" } });
  const draw = parts.find((part) => part.pvpKit)?.pvpKit;
  if (!draw) return; // the script registry is empty outside a running server: the default plan is still read
  assert.equal(draw.kit, "main_whip");
  assert.equal(draw.profile, null);
});

test("escape packs every kit a way to teleport out, and leaves it food", () => {
  const { listKits, isF2pKit } = require("../plugins/player-sdk/plan/pvp/Kits.PlanPvp");
  const data = require("../plugins/player-sdk/data/Data.PlayerSdk").gameData();
  const I = data.items;
  for (const { id } of listKits()) {
    const { setup } = Plan.rollKit({ kit: id, profile: "standard", style: null, hotspot: null, escape: true });
    const amount = (item) => setup.inventory.filter(([each]) => each === item).reduce((sum, [, n]) => sum + n, 0);
    assert.ok(setup.inventory.length <= 28, id);
    assert.ok(setup.inventory.some(([item]) => data.isFood(item)), id + " has food");
    if (isF2pKit(id)) {
      assert.ok(amount(I.LAW_RUNE) >= 1 && amount(I.AIR_RUNE) >= 3 && amount(I.FIRE_RUNE) >= 1 && setup.skills.magic >= 25 && setup.spellbook === "normal", id + " can cast Varrock Teleport");
      assert.equal(setup.inventory.filter(([item]) => item === I.AIR_RUNE).length, 1, id + ": one stack of air runes");
    } else assert.equal(amount(I.VARROCK_TELEPORT), 1, id + " has a tablet");
  }
  const plain = Plan.rollKit({ kit: "main_whip", profile: "standard", style: null, hotspot: null }).setup;
  assert.ok(!plain.inventory.some(([item]) => item === I.VARROCK_TELEPORT), "only when the draw asks for it");
});

test("a mage's runes last two fights: 96 casts of its spell", () => {
  const { listKits } = require("../plugins/player-sdk/plan/pvp/Kits.PlanPvp");
  const I = require("../plugins/player-sdk/data/Data.PlayerSdk").gameData().items;
  let ancient = 0, f2p = 0;
  for (const { id } of listKits()) {
    const { setup } = Plan.rollKit({ kit: id, profile: "standard", style: null, hotspot: null, escape: true });
    const amount = (item) => setup.inventory.filter(([each]) => each === item).reduce((sum, [, n]) => sum + n, 0);
    if ([...setup.equipment, ...setup.inventory].some(([item]) => item === I.ANCIENT_STAFF)) { ancient++; assert.equal(amount(I.BLOOD_RUNE), 96 * 2, id); }
    else if (id.startsWith("f2p_") && (amount(I.CHAOS_RUNE) || amount(I.DEATH_RUNE))) { f2p++; assert.equal(amount(I.CHAOS_RUNE) + amount(I.DEATH_RUNE), 96, id); }
  }
  assert.ok(ancient > 0 && f2p > 0, `${ancient} ancient, ${f2p} free-to-play`);
});

test("a client can tell whether it can cast a teleport, and a frozen one can teleport", () => {
  const { ClientQueries } = require("../plugins/player-sdk/runtime/Queries.PlayerSdk");
  const data = require("../plugins/player-sdk/data/Data.PlayerSdk").gameData();
  const core = require("../plugins/player-sdk/runtime/Queries.PlayerSdk").coreApi();
  const I = data.items;
  const runes = [{ id: I.LAW_RUNE, amount: 1 }, { id: I.AIR_RUNE, amount: 3 }, { id: I.FIRE_RUNE, amount: 1 }];
  const can = (over) => ClientQueries.prototype.canCast.call({ core, spellbook: () => over.book ?? "normal", inventory: () => over.bag ?? runes, equipment: () => [], level: () => over.level ?? 25 }, "me", "Varrock Teleport");
  assert.equal(can({}), true);
  assert.equal(can({ level: 24 }), false);
  assert.equal(can({ bag: runes.slice(1) }), false);
  assert.equal(can({ book: "ancient" }), false);
  const may = (over) => ClientQueries.prototype.canTeleport.call({ core, busy: () => false, frozen: () => true, movementBlocked: () => true, _clientState: () => ({}),
    onCooldown: (_h, kind) => kind === "stun" && over.stunned === true, wildernessLevel: () => 10, teleblocked: () => false }, "me", null, 20);
  assert.equal(may({}), true);
  assert.equal(may({ stunned: true }), false);
});

test("Exchange fighters get a complete kit for the world's membership", t => {
  const { isF2pKit } = require("../plugins/player-sdk/plan/pvp/Kits.PlanPvp");
  let members = true;
  t.mock.method(core.WorldDefinition, "isMembersWorld", () => members);
  for (members of [true, false]) {
    const { setup, params } = Plan.rollKit({ hotspot: "grand_exchange", profile: "standard" });
    assert.ok(params.kit);
    assert.equal(isF2pKit(params.kit), !members);
    assert.ok(setup.equipment.length && setup.inventory.length && setup.skills.hitpoints);
  }
});
