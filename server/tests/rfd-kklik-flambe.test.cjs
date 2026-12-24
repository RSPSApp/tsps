// From server/: node --test tests/rfd-kklik-flambe.test.cjs (after yarn build).
// Recipe for Disaster, Freeing Sir Amik Varze: K'klik's flambe played in a real, headless world. The rub tile 3209,3214 and
// the ice-gloves run are the recording RFD-SirAmikVarze's (rev 243.1); the fire without gloves is the Wiki's (up to 50, or
// up to 5 behind an anti-dragonfire shield).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const TOKEN = 7478;
const BRULEE = 7475; // the brulee with cinnamon, ready to flambe
const SUPREME = 7476;
const RUB_TILE = [3209, 3214, 0];
// Option indexes (the SDK does not see a multi-chatbox menu's texts): "Please flambe this creme brulee for me.", then
// "Go ahead, I'll be fine." in K'klik's glove warning.
const FLAMBE = 0;
const GO_AHEAD = 0;

async function flambe(t, equipment, choices) {
  const s = await scenario(t, {
    at: RUB_TILE, seed: 7, equipment,
    quests: { "Recipe for Disaster": 4 },
    skills: { hitpoints: 99 },
    inventory: [{ item: TOKEN, amount: 1 }, { item: BRULEE, amount: 1 }],
  });
  s.player.setAttribute("recipe-for-disaster:amik-state", 1);
  const inventory = s.player.getInventory();
  assert.equal(inventory.getAmount(TOKEN), 1);
  assert.equal(inventory.getAmount(BRULEE), 1);
  const before = s.player.getHitpoints();
  const messages = [];
  const send = s.player.sendMessage.bind(s.player);
  s.player.sendMessage = (text, ...rest) => { messages.push(text); return send(text, ...rest); };
  t.after(() => { s.player.sendMessage = send; });
  const run = await s.run(async (sdk) => {
    const slot = sdk.client.read.getInventory().findIndex((item) => item?.id === TOKEN);
    await sdk.client.write.useItem(slot, "Rub");
    await sdk.client.actions.waitForTicks(9);
    await sdk.client.actions.navigateDialog(choices, { timeoutTicks: 60 });
  }, { maxTicks: 200 });
  assert.equal(run.reached, true, run.why);
  // The fire lands two ticks after the last line's continue; the swap five after that, home three after.
  await s.ticks(20);
  return { s, before, after: s.player.getHitpoints(), messages, inventory };
}

test("flambe without ice gloves: the Wiki's dragonfire, up to 50, and the brulee is still flambed", async (t) => {
  const r = await flambe(t, [], [FLAMBE, GO_AHEAD]);
  const lost = r.before - r.after;
  assert.ok(lost > 0 && lost <= 50, `lost ${lost} hitpoints`);
  assert.equal(r.inventory.getAmount(SUPREME), 1);
  assert.equal(r.inventory.getAmount(TOKEN), 0);
  assert.ok(!r.messages.includes("Your shield absorbs most of the dragon fire!"));
  const tile = r.s.player.getLocation();
  assert.deepEqual([tile.getX(), tile.getY(), tile.getZ()], RUB_TILE, "back on the rub tile");
});

test("flambe without ice gloves behind a dragonfire shield: 5 or less, and the shield's message", async (t) => {
  const r = await flambe(t, ["Dragonfire shield"], [FLAMBE, GO_AHEAD]);
  const lost = r.before - r.after;
  assert.ok(lost >= 0 && lost <= 5, `lost ${lost} hitpoints`);
  assert.ok(r.messages.includes("Your shield absorbs most of the dragon fire!"));
  assert.equal(r.inventory.getAmount(SUPREME), 1);
});

test("flambe with ice gloves, as recorded: no damage (two 0 hitsplats, ticks 3085 and 3091)", async (t) => {
  const r = await flambe(t, ["Ice gloves"], [FLAMBE]);
  assert.equal(r.after, r.before);
  assert.equal(r.inventory.getAmount(SUPREME), 1);
  assert.ok(r.messages.includes("The dragon's token has vanished from your backpack."));
});
