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
const STAGE_RANTZ = 115; // live varp 416: Rantz asked the player to help Gnormadium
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

/** Register the real dialogue runtime and route its variant choice to the quest handler. */
function dialogueHandlers(t) {
  const handlers = {};
  const api = new Proxy({
    core,
    onCustomEvent(name, handler) { handlers[name] = handler; },
  }, { get: (object, key) => object[key] ?? (() => {}) });
  require("../plugins/npcs/NpcDialogues.plugin").register(api);
  t.mock.method(PluginManager, "emitNpcDialogueVariant", (context) => variant(context));
  return handlers;
}

function startNpc(player, npcId, parentId) {
  let steps = null;
  const request = {
    player,
    npc: { getId: () => npcId, getRealId: () => parentId },
    npcId,
    select: (value) => { steps = value; return []; },
    handled: false,
  };
  const { CacheDefinitions } = core;
  assert.equal(CacheDefinitions.getNpc(parentId)?.transforms?.includes(npcId) || parentId === npcId, true,
    `${npcId} is a child of ${parentId}`);
  return { request, steps: () => steps };
}

test("Talk-to on an unindexed glider child reaches the quest transcript through its clicked parent", (t) => {
  const handlers = dialogueHandlers(t);
  const player = new Player(null);
  player.setAttribute(STAGE_ATTRIBUTE, STAGE_RANTZ);
  const { request, steps } = startNpc(player, 10445, 1359);
  handlers["npc-dialogue:start"](request);
  assert.ok(steps(), "the transcript resolves for the unindexed child");
  assert.ok(JSON.stringify(steps()).includes("Rantz said I should help you finish this project."));
});

test("an unrelated NPC sharing a cache name keeps its own transcript", (t) => {
  const handlers = dialogueHandlers(t);
  const { request, steps } = startNpc(new Player(null), 3298, 3298);
  handlers["npc-dialogue:start"](request);
  const text = JSON.stringify(steps());
  assert.ok(text.includes("Hello, how's it going?"), "the generic Man conversation plays");
  assert.ok(!text.includes("What? Can't you see I'm busy?"), "it does not borrow Avan's page");
});

test("a multi-NPC child only borrows a sibling with its own cache name", (t) => {
  const handlers = dialogueHandlers(t);
  // Troll father's parent swaps between the frozen Ice block (706) and the freed Troll father (708).
  const { request, steps } = startNpc(new Player(null), 706, 1969);
  handlers["npc-dialogue:start"](request);
  assert.ok(!JSON.stringify(steps() ?? []).includes("Thanks again for freeing me"),
    "the still-frozen Ice block does not play the freed troll's line");
});
