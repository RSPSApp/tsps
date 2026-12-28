// Run from server/: node --test tests/walk-to-the-death-altar.test.cjs
//
// Mourning's End Part II: from the crystal dispenser the way to the Death Altar is down the stairs, through the light door into the temple's
// middle (9787, varbit 1157) and through the altar's own (9788, varbit 1158). The quest never opened the first, so nobody could walk there,
// and the route data had neither, nor any of the temple's stairs (10015-10018; their landings are those of plugins/objects/ClimbLinks.js).
// The light puzzle opens them: a save at the puzzle stage stands in the solved temple with the fixed mirror in 1_b turned east, which lights
// the middle's door; turning it west from inside the middle lights the altar's door instead.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");

const QUEST = "Mourning's End Part II", DISPENSER = [1912, 4639, 1], MIDDLE = [1867, 4639, 0], ALTAR = [1862, 4639, 0], STAIRS = [1886, 4639, 0], PUZZLE = 6, CRYSTAL_MADE = 5;
const LIGHT_PUZZLE = "mournings-end-part-ii:light-puzzle", MIRROR_1_B_WEST = 6;
const PILLAR_1_B = 9939, PILLAR_PANEL_ROTATE = (635 << 16) | 18; // mourning_temple_pillar_1_b; lighttemple_pillar's Rotate

/** The central mirror turned west, as the player turns it inside the middle: the altar's door lit, the middle's not. */
const lightAltarDoor = (bot) => {
  const state = bot.player.getAttribute(LIGHT_PUZZLE);
  bot.player.setAttribute(LIGHT_PUZZLE, { ...state, pillars: { ...state.pillars, "1_b": MIRROR_1_B_WEST } });
  PluginManager.emitCustomEvent("player:bootstrap-complete", { player: bot.player });
  return bot;
};

const walk = async (bot, [x, y, z]) => {
  const { result, why } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(x, y, 0, { z, timeoutTicks: 700 });
    const me = sdk.client.read.getPlayer();
    return { walked, at: [me.x, me.y, me.z] };
  }, { maxTicks: 760 });
  assert.ok(result, why);
  return result;
};
const said = ({ walked, at }) => `${at} ${JSON.stringify(walked).slice(0, 500)}`;

test("the way from the crystal dispenser goes down to the temple's middle", async (t) => {
  const down = await walk(await scenario(t, { at: DISPENSER, quests: { [QUEST]: PUZZLE } }), MIDDLE);
  assert.ok(down.walked.success, said(down));
});

test("a save at the puzzle stage walks from the stairs into the middle, turns the central mirror, and walks on to the altar", async (t) => {
  const bot = await scenario(t, { at: STAIRS, quests: { [QUEST]: PUZZLE } });
  const into = await walk(bot, MIDDLE);
  assert.ok(into.walked.success, said(into));
  const { result, why } = await bot.run(async (sdk) => {
    const { read, write, actions } = sdk.client;
    await actions.walkTo(1881, 4638, 0, { z: 0, timeoutTicks: 60 });
    write.interactLoc(1881, 4639, PILLAR_1_B, "Search");
    for (let i = 0; i < 10 && !read.isInterfaceOpen(635); i++) await actions.waitForTicks(1);
    const panel = read.isInterfaceOpen(635);
    write.send({ type: "dialogue_continue", widgetId: PILLAR_PANEL_ROTATE, childIndex: -1 });
    await actions.waitForTicks(2);
    return { panel, altarDoor: read.getVarbit(1158) };
  }, { maxTicks: 80 });
  assert.ok(result, why);
  assert.equal(result.panel, true, "the mirror's panel opens");
  assert.equal(result.altarDoor, 1, "turned west, the altar's door lights");
  const on = await walk(bot, ALTAR);
  assert.ok(on.walked.success, said(on));
  assert.deepEqual(on.at, ALTAR);
});

test("walkTo passes the open light door to the Death Altar, and back", async (t) => {
  const bot = lightAltarDoor(await scenario(t, { at: MIDDLE, quests: { [QUEST]: PUZZLE } }));
  const into = await walk(bot, ALTAR);
  assert.ok(into.walked.success, said(into));
  assert.deepEqual(into.at, ALTAR);
  const out = await walk(bot, MIDDLE);
  assert.ok(out.walked.success, said(out));
  assert.deepEqual(out.at, MIDDLE);
});

test("walkTo passes the middle's light door back to the stairs", async (t) => {
  const out = await walk(await scenario(t, { at: MIDDLE, quests: { [QUEST]: PUZZLE } }), STAIRS);
  assert.ok(out.walked.success, said(out));
  assert.deepEqual(out.at, STAIRS);
});

test("the middle's light door is closed before the dispenser is used", async (t) => {
  const shut = await walk(await scenario(t, { at: STAIRS, quests: { [QUEST]: CRYSTAL_MADE } }), MIDDLE);
  assert.equal(shut.walked.reason, "needs_requirements", said(shut));
  assert.deepEqual(shut.at, STAIRS);
});

test("a closed light door is no way", async (t) => {
  const shut = await walk(await scenario(t, { at: MIDDLE, quests: { [QUEST]: CRYSTAL_MADE } }), ALTAR);
  assert.equal(shut.walked.reason, "needs_requirements", said(shut));
  assert.deepEqual(shut.at, MIDDLE);
});

test("a click on the altar's light door lands on the tile beyond it, whichever of its three is clicked", async (t) => {
  for (const y of [4638, 4639, 4640]) {
    for (const [from, to] of [[1866, 1864], [1864, 1866]]) {
      const bot = lightAltarDoor(await scenario(t, { at: [from, y, 0], quests: { [QUEST]: PUZZLE } }));
      const { result, why } = await bot.run(async (sdk) => {
        const { read, write, actions } = sdk.client, start = read.getPlayer();
        write.interactLoc(1865, start.y, 9788, "Pass-through");
        // The player walks the two tiles, the door's (1865) first (rsprox 243/960001 ticks 1548, 4273).
        for (let i = 0; i < 10 && [start.x, 1865].includes(read.getPlayer().x); i++) await actions.waitForTicks(1);
        const { x, y } = read.getPlayer();
        return [x, y];
      }, { maxTicks: 20 });
      assert.deepEqual(result, [to, y], why ?? "");
    }
  }
});
