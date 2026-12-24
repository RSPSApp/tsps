// From server/: node --test tests/rfd-goblin-cook-scene.test.cjs (after yarn build).
// Recipe for Disaster, Freeing the Goblin generals: Mudknuckles's explosion played in a real, headless world
// against the RFD-GoblinGenerals capture (rev 243.1). Ticks are counted from the last Continue (capture tick 864).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const path = require("node:path");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require(path.resolve(__dirname, "../dist/plugins/PluginManager"));
const { NPC } = require(path.resolve(__dirname, "../dist/game/entity/impl/npc/NPC"));

const GOBLIN_COOK = 4850;
const GOBLIN_COOK_CHARRED = 4851;
const EXIT_ATTRIBUTE = "recipe-for-disaster:goblin-cook-scene-exit";
const SETUP = { quests: { "Recipe for Disaster": 4, "Goblin Diplomacy": "complete" }, inventory: [["Charcoal", 1]] };

async function handCharcoal(t, at, npcId, setup = SETUP) {
  const s = await scenario(t, { at, ...setup });
  s.player.setAttribute("recipe-for-disaster:goblin-stage", 10);
  // "You both gather around the cauldron": the step that ends the cook's conversation and starts the scene.
  const action = { player: s.player, npcId, stepId: "fASNA-", handled: false };
  PluginManager.emitCustomEvent("npc-dialogue:action", action);
  assert.equal(action.end, true, "the conversation ends where live plays the explosion");
  return s;
}

function tileOf(player) {
  const tile = player.getLocation();
  return [tile.getX(), tile.getY(), tile.getZ()];
}

test("the explosion scene runs on the capture's ticks and ends free on the burnt kitchen tile", async (t) => {
  // Who says what on the surface: the actors' overhead lines.
  const said = [];
  const forceChat = NPC.prototype.forceChat;
  NPC.prototype.forceChat = function (text) { said.push([this.getId(), text]); return forceChat.call(this, text); };
  t.after(() => { NPC.prototype.forceChat = forceChat; });
  const s = await handCharcoal(t, [2983, 9909, 0], GOBLIN_COOK);
  assert.equal(s.player.getInventory().getAmount(s.core.ItemIdentifiers.CHARCOAL), 0, "the charcoal goes at once");
  assert.equal(s.player.getAttribute("recipe-for-disaster:goblin-stage"), 15);
  assert.deepEqual(s.player.getAttribute(EXIT_ATTRIBUTE), [2981, 9875, 0], "a server stop mid-scene comes back at the burnt kitchen");
  assert.ok(s.player.getLocation().getX() > 6400, "the scene plays in a copy of the kitchen");

  await s.ticks(54);
  assert.equal(s.sdk.client.read.getVarbit(1868), 0, "1868 waits for the cauldron to go up");
  await s.ticks(1);
  assert.equal(s.sdk.client.read.getVarbit(1868), 2, "100goblin_explosion is 2 at tick 919, 55 ticks in");

  await s.ticks(45);
  assert.deepEqual(said.find(([, text]) => text === "Ah. That'd be Mudknuckles again then."), [663, "Ah. That'd be Mudknuckles again then."],
    "the green goblin says it (tick 921)");
  assert.deepEqual(tileOf(s.player), [2987, 9871, 0], "the scene ends on the real burnt kitchen tile (tick 959)");
  assert.equal(s.player.getMovementQueue().isMovementBlocked(), false, "movement is free again");
  assert.equal(s.player.getArea?.() ?? null, null, "the scene's area is gone");
  assert.equal(s.player.getAttribute(EXIT_ATTRIBUTE) ?? null, null, "the saved exit is cleared");
});

test("the player and Mudknuckles both face the cauldron from tick 3, wherever the charcoal was handed over (#8304)", async (t) => {
  // Capture 866-867: the cook on 2981,9909 turns to 2981,9910, the player on 2983,9910 to 2982,9910. He wanders in
  // the kitchen, so the talk can end several tiles off, north of the cauldron included.
  const NORTH = 1024, WEST = 512;
  for (const at of [[2981, 9908, 0], [2982, 9909, 0], [2983, 9908, 0], [2983, 9910, 0], [2982, 9907, 0], [2979, 9909, 0], [2977, 9910, 0], [2985, 9910, 0], [2981, 9915, 0]]) {
    const s = await handCharcoal(t, at, GOBLIN_COOK);
    const cook = [...s.core.World.getNpcs()].find((npc) => npc?.getId?.() === GOBLIN_COOK && npc.__questSceneOwner === s.player);
    // Both actors' tiles, with the cook's first (2982,9908) as the copy's anchor.
    const [baseX, baseY] = [cook.getLocation().getX() - 2982, cook.getLocation().getY() - 9908];
    const seen = (mobile) => [mobile.getLocation().getX() - baseX, mobile.getLocation().getY() - baseY, mobile.getFacingAngle()];
    const crossed = [];
    for (let tick = 0; tick < 3; tick++) {
      const [x, y] = seen(s.player);
      if (x >= 2980 && x <= 2982 && y >= 9910 && y <= 9912) crossed.push([x, y]);
      await s.ticks(1);
    }
    assert.deepEqual(crossed, [], `${at}: the walk goes round the cauldron`);
    for (const tick of [3, 4, 12]) {
      if (tick > 3) await s.ticks(tick === 4 ? 1 : 8);
      assert.deepEqual(seen(s.player), [2983, 9910, WEST], `${at}: the player at tick ${tick}`);
      assert.deepEqual(seen(cook), [2981, 9909, NORTH], `${at}: Mudknuckles at tick ${tick}`);
    }
  }
});

test("charcoal handed to the charred cook in the burnt kitchen starts the scene on the kitchen's tile", async (t) => {
  // Main's ladder always led to the burnt kitchen, so an old save at goblin stage 10 can stand there.
  const s = await handCharcoal(t, [2981, 9872, 0], GOBLIN_COOK_CHARRED);
  assert.equal(s.player.getAttribute("recipe-for-disaster:goblin-stage"), 15, "the scene started");
  // The walk round the cauldron (capture 864-866: 2981,9908 to 2982,9909, 2983,9909, 2983,9910) takes its first
  // step as the scene opens and is over two ticks later, inside the copied kitchen. From the player's own tile in
  // the burnt kitchen they would still be walking north through the copy's walls.
  const [x0, y0] = tileOf(s.player);
  await s.ticks(2);
  const [x2, y2] = tileOf(s.player);
  assert.deepEqual([x2 - x0, y2 - y0], [1, 1], "the last two steps of the walk round the cauldron");
  await s.ticks(3);
  assert.deepEqual(tileOf(s.player).slice(0, 2), [x2, y2], "the walk is over: the scene started on the kitchen's tile");
  await s.ticks(95);
  assert.deepEqual(tileOf(s.player), [2987, 9871, 0]);
  assert.equal(s.player.getMovementQueue().isMovementBlocked(), false);
});

test("ground charcoal does for Mudknuckles too (Wiki: Ground charcoal)", async (t) => {
  // Wiki (Ground charcoal): "It can also be used ... when Mudknuckles asks for charcoal."
  const ground = { ...SETUP, inventory: [["Ground charcoal", 1]] };
  const variant = (player) => PluginManager.emitNpcDialogueVariant({
    player, npcId: GOBLIN_COOK, pages: [{ page: "Recipe for Disaster/Freeing the Goblin generals", variants: [] }],
  })?.variant;
  const asked = await scenario(t, { at: [2983, 9909, 0], ...ground });
  asked.player.setAttribute("recipe-for-disaster:goblin-stage", 10);
  assert.equal(variant(asked.player), "asking-around-goblin-village-talking-to-the-goblin-cook-again-with-charcoal-in-inventory",
    "the cook's charcoal conversation opens with ground charcoal carried");
  const s = await handCharcoal(t, [2983, 9909, 0], GOBLIN_COOK, ground);
  const { ItemIdentifiers } = s.core;
  assert.equal(s.player.getInventory().getAmount(ItemIdentifiers.GROUND_CHARCOAL), 0, "the ground charcoal goes");
  assert.equal(s.player.getAttribute("recipe-for-disaster:goblin-stage"), 15, "the scene started");
});

test("a save made inside the scene's copy logs in at the burnt kitchen", async (t) => {
  const s = await scenario(t, { at: [2981, 9908, 0], quests: { "Recipe for Disaster": 4 } });
  s.player.setAttribute(EXIT_ATTRIBUTE, [2981, 9875, 0]);
  PluginManager.emitPlayerLogin({ player: s.player, username: s.username, isNewAccount: false });
  await s.ticks(1);
  assert.deepEqual(tileOf(s.player), [2981, 9875, 0]);
  assert.equal(s.player.getAttribute(EXIT_ATTRIBUTE) ?? null, null);
});
