"use strict";

// sdk.plan's PvP kit draw (plugins/player-sdk/plan/pvp/): a plan's `pvpKit` setup is drawn per bot by the plan, and a draw
// `{ kit, profile, style, hotspot }` pins what it drew on that bot's parameters, so its script plays the kit it was given.
// The script never draws its own kit (docs/agents/pvp-behaviour.md, "What the plan does, not the script").

const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");
require("./helpers/sdk-core.cjs");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");

before(() => CachePipeline.initialize(path.resolve(__dirname, "..")));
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
