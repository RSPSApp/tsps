"use strict";

/**
 * Gnormadium is a multi-NPC: varp/varbit 9567 (pilot_multinpc_var) swaps him for
 * the pilot of whichever glider destination the player has unlocked (10445-10451).
 * Every one of those forms still has to select the One Small Favour transcript at
 * the landing-light stage, or its "Rantz said I should help you finish this
 * project." option is missing and the quest softlocks.
 */
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");

const STAGE_ATTRIBUTE = "quest.one_small_favour.stage";
const STAGE_RANTZ = 18;
const VARIANT = "the-various-favours-are-asked-helping-gnormadium-with-the-gnome-glider";
const GNORMADIUM_IDS = [7516, 7517, 10445, 10446, 10447, 10448, 10450, 10451];

let core;
let variant;

function api() {
  return new Proxy({
    core,
    onNpcDialogueVariant(handler) { variant = handler; },
  }, { get: (object, key) => object[key] ?? (() => {}) });
}

before(async () => {
  await CachePipeline.initialize(process.cwd());
  core = PluginManager.getCoreApi();
  require("../plugins/quests/quests/OneSmallFavour.Quest")(api());
});

test("every Gnormadium pilot form selects the quest transcript at the landing-light stage", () => {
  const player = new Player(null);
  player.setAttribute(STAGE_ATTRIBUTE, STAGE_RANTZ);
  for (const npcId of GNORMADIUM_IDS) {
    assert.equal(variant({ player, npcId }), VARIANT, `npc ${npcId}`);
  }
});

test("the selected transcript carries the option that advances the quest", () => {
  const data = require("../data/definitions/npc-dialogues.json")["One Small Favour"];
  assert.ok(JSON.stringify(data.variants[VARIANT]).includes("Rantz said I should help you finish this project."));
});

test("the pilot forms are the cache's Gnormadium transforms", () => {
  for (const npcId of GNORMADIUM_IDS) {
    const definition = core.NpcDefinition.forId(npcId);
    assert.equal(definition.getName(), "Gnormadium Avlafrim", `npc ${npcId}`);
  }
});
